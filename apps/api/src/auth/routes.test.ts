import type { FastifyInstance } from 'fastify';
import type { Redis } from 'ioredis';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { loadApiConfig } from '../config.js';
import { setupTestDb, type TestDb } from '../db/test-db.js';
import { hashPassword } from './passwords.js';

// Estes testes exercitam as rotas, não o limite (que tem testes próprios): o limitador sempre permite.
const allowAll = { consume: async () => ({ allowed: true, remaining: 99, retryAfterSec: 0 }) };

let db: TestDb;
let app: FastifyInstance;

const env = {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgres://x:x@localhost:5432/x',
  WORKER_DATABASE_URL: 'postgres://x:x@localhost:5432/x',
  REDIS_URL: 'redis://localhost:6379',
  MASTER_KEY: Buffer.alloc(32, 7).toString('base64'),
  JWT_SECRET: 'segredo-de-teste-com-mais-de-32-caracteres',
  WEB_ORIGIN: 'https://lembra.exemplo.com',
  VAPID_PUBLIC_KEY: 'pub',
  VAPID_PRIVATE_KEY: 'priv',
  VAPID_SUBJECT: 'mailto:contato@exemplo.com',
};

const credentials = { email: 'ana@exemplo.com', password: 'Senha-bem-longa-1' };
const registration = { ...credentials, timezone: 'America/Sao_Paulo' };

type Res = Awaited<ReturnType<FastifyInstance['inject']>>;
const cookieOf = (res: Res, name: string) => res.cookies.find((c) => c.name === name);
const cookieValue = (res: Res, name: string) => cookieOf(res, name)?.value ?? '';

function register(body: unknown = registration) {
  return app.inject({ method: 'POST', url: '/auth/register', payload: body as object });
}

function login(body: unknown = credentials) {
  return app.inject({ method: 'POST', url: '/auth/login', payload: body as object });
}

/** Requisição de quem já tem sessão: cookies de `res` e, se pedido, o cabeçalho CSRF. */
function withSession(res: Res, method: 'GET' | 'POST', url: string, csrfHeader?: string) {
  return app.inject({
    method,
    url,
    cookies: {
      access: cookieValue(res, 'access'),
      refresh: cookieValue(res, 'refresh'),
      csrf: cookieValue(res, 'csrf'),
    },
    headers: csrfHeader === undefined ? {} : { 'x-csrf-token': csrfHeader },
  });
}

beforeAll(async () => {
  db = await setupTestDb();
  app = await buildApp({ config: loadApiConfig(env), pool: db.appPool, redis: {} as Redis, limiter: allowAll });
});

afterAll(async () => {
  await app.close();
  await db.close();
});

beforeEach(async () => {
  await db.adminPool.query('truncate users cascade');
});

describe('POST /auth/register', () => {
  it('cria a conta, abre a sessão e devolve só os dados públicos', async () => {
    const res = await register();
    expect(res.statusCode).toBe(201);
    expect(Object.keys(res.json()).sort()).toEqual(['email', 'id', 'timezone']);
    expect(cookieValue(res, 'access')).not.toBe('');
    expect(cookieValue(res, 'refresh')).not.toBe('');
  });

  it('recusa o mesmo e-mail com maiúsculas e espaços (409)', async () => {
    await register();
    const res = await register({ ...registration, email: ' ANA@Exemplo.com ' });
    expect(res.statusCode).toBe(409);
  });

  it('senha curta, fuso inválido e corpo malformado dão 422', async () => {
    expect((await register({ ...registration, password: '123456789' })).statusCode).toBe(422);
    expect((await register({ ...registration, timezone: 'Marte/Olimpo' })).statusCode).toBe(422);
    expect((await register({ email: 'nao-e-email', password: 'Senha-bem-longa-1', timezone: 'UTC' })).statusCode).toBe(422);
    expect((await register({})).statusCode).toBe(422);
  });

  it.each([
    ['sem maiúscula', 'senha-bem-longa-1'],
    ['sem minúscula', 'SENHA-BEM-LONGA-1'],
    ['sem número', 'Senha-bem-longa'],
    ['sem caractere especial', 'SenhaBemLonga1'],
    ['espaço não conta como especial', 'Senha bem longa 1'],
    ['curta', 'Senha-1'],
  ])('senha %s dá 422 com a regra na mensagem', async (_name, password) => {
    const res = await register({ ...registration, password });
    expect(res.statusCode).toBe(422);
    expect(res.json().message).toBe(
      'A senha precisa ter pelo menos 10 caracteres, com maiúscula, minúscula, número e caractere especial.',
    );
    expect(res.json().issues).toEqual([{ path: ['password'], code: 'custom' }]);
  });

  it('letra acentuada conta como maiúscula', async () => {
    expect((await register({ ...registration, password: 'Árvore-verde-1' })).statusCode).toBe(201);
  });

  it('conta antiga com senha fraca continua entrando', async () => {
    await register();
    await db.adminPool.query('update users set password_hash = $1', [await hashPassword('senhafraca')]);
    const res = await app.inject({ method: 'POST', url: '/auth/login', payload: { email: 'ana@exemplo.com', password: 'senhafraca' } });
    expect(res.statusCode).toBe(200);
  });

  it('recusa senha absurdamente longa (evita gastar CPU no argon2)', async () => {
    const res = await register({ ...registration, password: 'a'.repeat(5000) });
    expect(res.statusCode).toBe(422);
  });
});

describe('POST /auth/login', () => {
  beforeEach(async () => {
    await register();
  });

  it('define cookies httpOnly + SameSite=Strict, e o csrf legível pelo JS', async () => {
    const res = await login();
    expect(res.statusCode).toBe(200);
    expect(cookieOf(res, 'access')).toMatchObject({ httpOnly: true, sameSite: 'Strict' });
    expect(cookieOf(res, 'refresh')).toMatchObject({ httpOnly: true, sameSite: 'Strict' });
    expect(cookieOf(res, 'csrf')?.httpOnly).toBeFalsy();
    expect(cookieOf(res, 'csrf')?.sameSite).toBe('Strict');
  });

  it('senha errada e e-mail inexistente dão exatamente a mesma resposta 401', async () => {
    const wrong = await login({ ...credentials, password: 'senha-errada-123' });
    const unknown = await login({ email: 'ninguem@exemplo.com', password: 'senha-errada-123' });
    expect(wrong.statusCode).toBe(401);
    expect(unknown.statusCode).toBe(401);
    expect(wrong.json()).toEqual({ message: 'E-mail ou senha incorretos.' });
    expect(unknown.json()).toEqual(wrong.json());
    expect(wrong.cookies).toHaveLength(0);
  });

  it('corpo malformado dá 422', async () => {
    expect((await login({ email: 'ana@exemplo.com' })).statusCode).toBe(422);
  });
});

describe('cookies em produção', () => {
  it('ficam Secure fora do ambiente de teste', async () => {
    const prod = await buildApp({
      config: loadApiConfig({ ...env, NODE_ENV: 'production' }),
      pool: db.appPool,
      redis: {} as Redis,
      limiter: allowAll,
    });
    try {
      const res = await prod.inject({ method: 'POST', url: '/auth/register', payload: registration });
      expect(res.statusCode).toBe(201);
      for (const name of ['access', 'refresh', 'csrf']) {
        expect(res.cookies.find((c) => c.name === name)?.secure).toBe(true);
      }
    } finally {
      await prod.close();
    }
  });
});

describe('GET /me', () => {
  it('sem cookie recebe 401', async () => {
    expect((await app.inject({ method: 'GET', url: '/me' })).statusCode).toBe(401);
  });

  it('com cookie de acesso adulterado recebe 401', async () => {
    const res = await app.inject({ method: 'GET', url: '/me', cookies: { access: 'lixo.lixo.lixo' } });
    expect(res.statusCode).toBe(401);
  });

  it('com sessão válida devolve id, e-mail e fuso (sem o hash da senha)', async () => {
    const reg = await register();
    const me = await withSession(reg, 'GET', '/me');
    expect(me.statusCode).toBe(200);
    expect(me.json()).toEqual({ id: reg.json().id, email: 'ana@exemplo.com', timezone: 'America/Sao_Paulo' });
  });
});

describe('CSRF', () => {
  it('POST autenticado sem x-csrf-token recebe 403', async () => {
    const reg = await register();
    expect((await withSession(reg, 'POST', '/auth/logout')).statusCode).toBe(403);
  });

  it('cabeçalho diferente do cookie recebe 403', async () => {
    const reg = await register();
    expect((await withSession(reg, 'POST', '/auth/logout', 'outro-valor')).statusCode).toBe(403);
  });

  it('refresh também exige o cabeçalho', async () => {
    const reg = await register();
    expect((await withSession(reg, 'POST', '/auth/refresh')).statusCode).toBe(403);
  });
});

describe('POST /auth/refresh e /auth/logout', () => {
  it('refresh renova a sessão; o refresh antigo, reaproveitado, derruba a família inteira', async () => {
    const reg = await register();
    const renewed = await withSession(reg, 'POST', '/auth/refresh', cookieValue(reg, 'csrf'));
    expect(renewed.statusCode).toBe(200);
    expect(cookieValue(renewed, 'refresh')).not.toBe(cookieValue(reg, 'refresh'));
    expect((await withSession(renewed, 'GET', '/me')).statusCode).toBe(200);

    // Repetida logo em seguida (duas abas): a sessão sobrevive.
    const twin = await withSession(reg, 'POST', '/auth/refresh', cookieValue(reg, 'csrf'));
    expect(twin.statusCode).toBe(200);
    expect((await withSession(renewed, 'POST', '/auth/refresh', cookieValue(renewed, 'csrf'))).statusCode).toBe(200);

    // Fora da janela de tolerância, o mesmo reaproveitamento é roubo e derruba a família.
    await db.adminPool.query("update refresh_tokens set revoked_at = now() - interval '5 minutes' where replaced_by is not null");
    const reused = await withSession(reg, 'POST', '/auth/refresh', cookieValue(reg, 'csrf'));
    expect(reused.statusCode).toBe(401);

    const afterTheft = await withSession(renewed, 'POST', '/auth/refresh', cookieValue(renewed, 'csrf'));
    expect(afterTheft.statusCode).toBe(401);
  });

  it('refresh sem cookie recebe 401', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/refresh',
      cookies: { csrf: 'x' },
      headers: { 'x-csrf-token': 'x' },
    });
    expect(res.statusCode).toBe(401);
  });

  it('depois do logout o refresh antigo recebe 401 e os cookies são apagados', async () => {
    const reg = await register();
    const out = await withSession(reg, 'POST', '/auth/logout', cookieValue(reg, 'csrf'));
    expect(out.statusCode).toBe(204);
    for (const name of ['access', 'refresh', 'csrf']) {
      expect(cookieOf(out, name)?.value).toBe('');
    }
    const again = await withSession(reg, 'POST', '/auth/refresh', cookieValue(reg, 'csrf'));
    expect(again.statusCode).toBe(401);
  });

  it('logout com o endpoint do aparelho desassocia esse aparelho, e só ele, do usuário que sai', async () => {
    const ana = await register();
    const outra = await app.inject({
      method: 'POST',
      url: '/auth/register',
      payload: { email: 'outra@exemplo.com', password: 'Senha-bem-longa-1', timezone: 'UTC' },
    });
    const sub = (userId: string, endpoint: string) =>
      db.adminPool.query(
        "insert into push_subscriptions (user_id, endpoint, p256dh, auth) values ($1, $2, 'k', 'a')",
        [userId, endpoint],
      );
    const anaId = ana.json().id as string;
    await sub(anaId, 'https://fcm.googleapis.com/fcm/send/ana-notebook');
    await sub(anaId, 'https://fcm.googleapis.com/fcm/send/ana-celular');
    await sub(outra.json().id as string, 'https://fcm.googleapis.com/fcm/send/da-outra');

    const out = await app.inject({
      method: 'POST',
      url: '/auth/logout',
      payload: { endpoint: 'https://fcm.googleapis.com/fcm/send/da-outra' },
      cookies: { refresh: cookieValue(ana, 'refresh'), csrf: cookieValue(ana, 'csrf') },
      headers: { 'x-csrf-token': cookieValue(ana, 'csrf') },
    });
    expect(out.statusCode).toBe(204);
    // O endpoint de outra pessoa não é apagado por quem faz logout.
    expect((await db.adminPool.query('select 1 from push_subscriptions')).rowCount).toBe(3);

    const own = await app.inject({
      method: 'POST',
      url: '/auth/logout',
      payload: { endpoint: 'https://fcm.googleapis.com/fcm/send/ana-notebook' },
      cookies: { refresh: cookieValue(ana, 'refresh'), csrf: cookieValue(ana, 'csrf') },
      headers: { 'x-csrf-token': cookieValue(ana, 'csrf') },
    });
    // Repetir o logout (resposta perdida) ainda desassocia o aparelho próprio: o dono vem do refresh.
    expect(own.statusCode).toBe(204);
    const left = await db.adminPool.query('select endpoint from push_subscriptions order by endpoint');
    expect(left.rows.map((r) => r.endpoint)).toEqual([
      'https://fcm.googleapis.com/fcm/send/ana-celular',
      'https://fcm.googleapis.com/fcm/send/da-outra',
    ]);
  });

  it('logout informa o endpoint e a assinatura do aparelho some', async () => {
    const reg = await register();
    const userId = reg.json().id as string;
    await db.adminPool.query(
      "insert into push_subscriptions (user_id, endpoint, p256dh, auth) values ($1, 'https://fcm.googleapis.com/fcm/send/ana-notebook', 'k', 'a'), ($1, 'https://fcm.googleapis.com/fcm/send/ana-celular', 'k', 'a')",
      [userId],
    );
    const out = await app.inject({
      method: 'POST',
      url: '/auth/logout',
      payload: { endpoint: 'https://fcm.googleapis.com/fcm/send/ana-notebook' },
      cookies: { refresh: cookieValue(reg, 'refresh'), csrf: cookieValue(reg, 'csrf') },
      headers: { 'x-csrf-token': cookieValue(reg, 'csrf') },
    });
    expect(out.statusCode).toBe(204);
    const left = await db.adminPool.query('select endpoint from push_subscriptions');
    expect(left.rows.map((r) => r.endpoint)).toEqual(['https://fcm.googleapis.com/fcm/send/ana-celular']);
  });

  it('logout funciona mesmo com o token de acesso já expirado (só o CSRF é exigido)', async () => {
    const reg = await register();
    const res = await app.inject({
      method: 'POST',
      url: '/auth/logout',
      cookies: { refresh: cookieValue(reg, 'refresh'), csrf: cookieValue(reg, 'csrf') },
      headers: { 'x-csrf-token': cookieValue(reg, 'csrf') },
    });
    expect(res.statusCode).toBe(204);
    const again = await withSession(reg, 'POST', '/auth/refresh', cookieValue(reg, 'csrf'));
    expect(again.statusCode).toBe(401);
  });
});
