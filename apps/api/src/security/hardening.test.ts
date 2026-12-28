import Fastify, { type FastifyInstance } from 'fastify';
import type { Redis } from 'ioredis';
import { Writable } from 'node:stream';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { loadApiConfig } from '../config.js';
import { setupTestDb, type TestDb } from '../db/test-db.js';
import { signActionToken } from '../reminders/action-token.js';
import { allowAll, makeCall, signUp, testEnv } from '../testing/session.js';
import { BODY_LIMIT_BYTES, loggerOptions, registerHardening } from './hardening.js';

const config = loadApiConfig(testEnv);
const ORIGIN = 'https://lembra.exemplo.com';

let logs: string[];
const stream = () =>
  new Writable({
    write(chunk, _enc, cb) {
      logs.push(chunk.toString());
      cb();
    },
  });

async function bare(): Promise<FastifyInstance> {
  logs = [];
  const app = Fastify({ bodyLimit: BODY_LIMIT_BYTES, logger: loggerOptions(config, stream()) });
  await registerHardening(app, config);
  app.get('/ok', async () => ({ ok: true }));
  app.post('/echo', async (request) => ({ size: JSON.stringify(request.body).length }));
  app.get('/boom', async () => {
    throw new Error('falha em postgres://usuario:senha-secreta@host/db');
  });
  await app.ready();
  return app;
}

let app: FastifyInstance;
afterEach(async () => {
  await app?.close();
});

describe('cabeçalhos de segurança', () => {
  it('respostas trazem os cabeçalhos do helmet e não anunciam o framework', async () => {
    app = await bare();
    const res = await app.inject({ method: 'GET', url: '/ok' });
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBeDefined();
    expect(res.headers['strict-transport-security']).toBeDefined();
    expect(res.headers['content-security-policy']).toBeDefined();
    expect(res.headers['x-powered-by']).toBeUndefined();
  });
});

describe('CORS', () => {
  it('a origem do front recebe os cabeçalhos, com credenciais', async () => {
    app = await bare();
    const res = await app.inject({ method: 'GET', url: '/ok', headers: { origin: ORIGIN } });
    expect(res.headers['access-control-allow-origin']).toBe(ORIGIN);
    expect(res.headers['access-control-allow-credentials']).toBe('true');
    expect(res.headers.vary).toContain('Origin');
  });

  it('origem diferente de webOrigin não recebe cabeçalhos CORS', async () => {
    app = await bare();
    for (const origin of ['https://evil.example.com', 'https://lembra.exemplo.com.evil.com', 'null', 'http://lembra.exemplo.com']) {
      const res = await app.inject({ method: 'GET', url: '/ok', headers: { origin } });
      // Sem Allow-Origin o navegador bloqueia a resposta; o plugin emite Allow-Credentials sempre,
      // mas ele sozinho não concede nada a outra origem.
      expect(res.headers['access-control-allow-origin']).toBeUndefined();
    }
  });

  it('a pré-requisição (OPTIONS) do front libera os métodos e cabeçalhos da API', async () => {
    app = await bare();
    const res = await app.inject({
      method: 'OPTIONS',
      url: '/echo',
      headers: { origin: ORIGIN, 'access-control-request-method': 'PATCH', 'access-control-request-headers': 'content-type,x-csrf-token' },
    });
    expect(res.statusCode).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe(ORIGIN);
    expect(String(res.headers['access-control-allow-methods'])).toMatch(/PATCH/);
    expect(String(res.headers['access-control-allow-methods'])).toMatch(/DELETE/);
    expect(String(res.headers['access-control-allow-headers']).toLowerCase()).toContain('x-csrf-token');
  });

  it('a pré-requisição de outra origem não é liberada', async () => {
    app = await bare();
    const res = await app.inject({
      method: 'OPTIONS',
      url: '/echo',
      headers: { origin: 'https://evil.example.com', 'access-control-request-method': 'POST' },
    });
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('corpo e erros', () => {
  it('corpo acima de 100 KB dá 413 com mensagem genérica; abaixo passa', async () => {
    app = await bare();
    const big = await app.inject({ method: 'POST', url: '/echo', payload: { texto: 'x'.repeat(110 * 1024) } });
    expect(big.statusCode).toBe(413);
    expect(big.json()).toEqual({ message: 'Corpo da requisição grande demais.' });
    const small = await app.inject({ method: 'POST', url: '/echo', payload: { texto: 'x'.repeat(90 * 1024) } });
    expect(small.statusCode).toBe(200);
  });

  it('erro interno devolve mensagem genérica, sem stack nem detalhes, e o log não carrega a mensagem', async () => {
    app = await bare();
    const res = await app.inject({ method: 'GET', url: '/boom' });
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ message: 'Erro interno. Tente novamente.' });
    for (const leak of ['postgres', 'senha-secreta', 'stack', ' at ', 'Error']) expect(res.body).not.toContain(leak);
    const output = logs.join('');
    expect(output).toContain('"statusCode":500');
    expect(output).not.toContain('senha-secreta');
  });

  it('JSON malformado dá 400, tipo de conteúdo não aceito dá 415, rota inexistente dá 404', async () => {
    app = await bare();
    const bad = await app.inject({ method: 'POST', url: '/echo', headers: { 'content-type': 'application/json' }, payload: '{"a":' });
    expect(bad.statusCode).toBe(400);
    expect(bad.json()).toEqual({ message: 'JSON inválido.' });
    const media = await app.inject({ method: 'POST', url: '/echo', headers: { 'content-type': 'text/plain' }, payload: 'oi' });
    expect(media.statusCode).toBe(415);
    expect(media.json()).toEqual({ message: 'Tipo de conteúdo não aceito.' });
    const missing = await app.inject({ method: 'GET', url: '/nao-existe' });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toEqual({ message: 'Rota não encontrada.' });
  });
});

describe('log seguro', () => {
  it('redige cookie, authorization, senha, título e nota, mesmo aninhados', async () => {
    app = await bare();
    app.log.info(
      {
        req: { headers: { cookie: 'access=COOKIE-SECRETO', authorization: 'Bearer TOKEN-SECRETO' } },
        res: { headers: { 'set-cookie': 'refresh=SETCOOKIE-SECRETO' } },
        password: 'SENHA-SECRETA',
        title: 'TITULO-SECRETO',
        note: 'NOTA-SECRETA',
        body: { password: 'SENHA-ANINHADA', title: 'TITULO-ANINHADO', note: 'NOTA-ANINHADA' },
      },
      'teste de redação',
    );
    const output = logs.join('');
    expect(output).toContain('teste de redação');
    expect(output).toContain('[REDACTED]');
    expect(output).not.toMatch(/SECRET|ANINHAD/);
  });
});

describe('integrado ao app completo', () => {
  let db: TestDb;
  let full: FastifyInstance;

  beforeAll(async () => {
    db = await setupTestDb();
    logs = [];
    full = await buildApp({
      config,
      pool: db.appPool,
      redis: {} as Redis,
      limiter: allowAll,
      logStream: stream(),
    });
  });

  afterAll(async () => {
    await full.close();
    await db.close();
  });

  it('nenhum log capturado durante cadastro, login e criação de lembrete contém a senha, o cookie ou o título', async () => {
    const reg = await full.inject({
      method: 'POST',
      url: '/auth/register',
      payload: { email: 'ana@exemplo.com', password: 'Senha-bem-longa-1', timezone: 'UTC' },
    });
    const cookie = (name: string) => reg.cookies.find((c) => c.name === name)!.value;
    await full.inject({ method: 'POST', url: '/auth/login', payload: { email: 'ana@exemplo.com', password: 'Senha-bem-longa-1' } });
    await full.inject({ method: 'POST', url: '/auth/login', payload: { email: 'ana@exemplo.com', password: 'senha-errada-123' } });
    const created = await full.inject({
      method: 'POST',
      url: '/reminders',
      payload: { title: 'Titulo-Sigiloso-123', note: 'Nota-Sigilosa-456', dueAt: new Date(Date.now() + 3600_000).toISOString(), timezone: 'UTC' },
      cookies: { access: cookie('access'), csrf: cookie('csrf') },
      headers: { 'x-csrf-token': cookie('csrf') },
    });
    expect(created.statusCode).toBe(201);

    const output = logs.join('');
    expect(output.length).toBeGreaterThan(0);
    for (const secret of ['senha-bem-longa', 'senha-errada', 'Sigiloso', 'Sigilosa', 'exemplo.com', cookie('access'), cookie('refresh'), cookie('csrf')]) {
      expect(output).not.toContain(secret);
    }
  });

  it('depois de POST /actions, nenhuma linha de log contém o token de ação', async () => {
    const reg = await full.inject({
      method: 'POST',
      url: '/auth/register',
      payload: { email: 'acao@exemplo.com', password: 'Senha-bem-longa-1', timezone: 'UTC' },
    });
    const cookie = (name: string) => reg.cookies.find((c) => c.name === name)!.value;
    const created = await full.inject({
      method: 'POST',
      url: '/reminders',
      payload: { title: 'Lembrete', dueAt: new Date(Date.now() + 3600_000).toISOString(), timezone: 'UTC' },
      cookies: { access: cookie('access'), csrf: cookie('csrf') },
      headers: { 'x-csrf-token': cookie('csrf') },
    });
    const token = signActionToken(config.jwtSecret, { userId: reg.json().id, reminderId: created.json().id }, new Date());
    logs.length = 0;
    expect((await full.inject({ method: 'POST', url: '/actions', payload: { token, action: 'snooze' } })).statusCode).toBe(200);
    const bad = token.slice(0, -2) + 'xx';
    expect((await full.inject({ method: 'POST', url: '/actions', payload: { token: bad, action: 'snooze' } })).statusCode).toBe(401);

    const output = logs.join('');
    expect(output.length).toBeGreaterThan(0);
    for (const secret of [token, bad, token.split('.')[2]!]) expect(output).not.toContain(secret);
  });

  it('422 de validação traz message e issues (path e code), sem repetir o valor enviado', async () => {
    const ana = await signUp(full, 'bia@exemplo.com');
    const call = makeCall(full);
    const res = await call(ana, 'POST', '/reminders', {
      title: `Segredo-${'a'.repeat(250)}`,
      dueAt: new Date(Date.now() + 3600_000).toISOString(),
      timezone: 'UTC',
    });
    expect(res.statusCode).toBe(422);
    const body = res.json();
    expect(body.message).toBe('Dados inválidos.');
    expect(body.issues).toEqual([{ path: ['title'], code: expect.any(String) }]);
    expect(res.body).not.toContain('Segredo');
  });

  it('422 também traz issues nas rotas de cadastro e de push', async () => {
    const ana = await signUp(full, 'carla@exemplo.com');
    const call = makeCall(full);
    const reg = await full.inject({ method: 'POST', url: '/auth/register', payload: { email: 'x', password: 'curta', timezone: 'UTC' } });
    expect(reg.statusCode).toBe(422);
    expect(reg.json().issues.map((i: { path: string[] }) => i.path[0]).sort()).toEqual(['email', 'password'].sort());
    const push = await call(ana, 'POST', '/push/subscriptions', { endpoint: 'https://evil.example.com/x', keys: { p256dh: 'a', auth: 'b' } });
    expect(push.statusCode).toBe(422);
    expect(push.json().issues).toEqual([{ path: ['endpoint'], code: expect.any(String) }]);
  });
});
