import type { FastifyInstance } from 'fastify';
import { Redis } from 'ioredis';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { loadApiConfig } from '../config.js';
import { setupTestDb, type TestDb } from '../db/test-db.js';
import { allowAll, makeCall, signUp, testEnv } from '../testing/session.js';
import { recordAudit } from './audit.js';

const REDIS_URL = process.env.TEST_REDIS_URL ?? 'redis://localhost:6379';
const TEST_DB = 3;

let db: TestDb;
let app: FastifyInstance;
let call: ReturnType<typeof makeCall>;

const registration = { email: 'ana@exemplo.com', password: 'Senha-bem-longa-1', timezone: 'UTC' };
const events = async () =>
  (await db.adminPool.query('select event, user_id, ip, meta from audit_log order by id')).rows as {
    event: string;
    user_id: string | null;
    ip: string | null;
    meta: Record<string, unknown>;
  }[];
const names = async () => (await events()).map((e) => e.event);

const register = (a: FastifyInstance = app, ip = '10.9.8.7') =>
  a.inject({ method: 'POST', url: '/auth/register', payload: registration, remoteAddress: ip });
const login = (password: string, a: FastifyInstance = app, email = registration.email, ip = '10.9.8.7') =>
  a.inject({ method: 'POST', url: '/auth/login', payload: { email, password }, remoteAddress: ip });

beforeAll(async () => {
  db = await setupTestDb();
  app = await buildApp({ config: loadApiConfig(testEnv), pool: db.appPool, redis: {} as Redis, limiter: allowAll });
  call = makeCall(app);
});

afterAll(async () => {
  await app.close();
  await db.close();
});

beforeEach(async () => {
  await db.adminPool.query('truncate users cascade');
  await db.adminPool.query('truncate audit_log');
});

describe('recordAudit', () => {
  it('grava o evento com usuário, IP e meta', async () => {
    const reg = await register();
    const id = reg.json().id as string;
    await db.adminPool.query('truncate audit_log');
    await recordAudit(db.appPool, { event: 'logout', userId: id, ip: '1.2.3.4', meta: { route: '/x', n: 2, ok: true } });
    expect(await events()).toEqual([{ event: 'logout', user_id: id, ip: '1.2.3.4', meta: { route: '/x', n: 2, ok: true } }]);
  });

  it('aceita evento sem usuário, sem IP e sem meta', async () => {
    await recordAudit(db.appPool, { event: 'login_failure' });
    expect(await events()).toEqual([{ event: 'login_failure', user_id: null, ip: null, meta: {} }]);
  });

  it('descarta do meta qualquer chave com nome de segredo', async () => {
    await recordAudit(db.appPool, {
      event: 'login_failure',
      meta: {
        reason: 'wrong_password',
        password: 'senha-x',
        email: 'a@b.com',
        accessToken: 't',
        refresh_token: 'r',
        Cookie: 'c',
        title: 'titulo',
        note: 'nota',
        authorization: 'Bearer x',
      },
    });
    expect((await events())[0]!.meta).toEqual({ reason: 'wrong_password' });
  });

  it('nunca lança: usuário inexistente ou banco indisponível não derrubam quem chamou', async () => {
    await expect(
      recordAudit(db.appPool, { event: 'logout', userId: '11111111-1111-4111-8111-111111111111' }),
    ).resolves.toBeUndefined();
    const broken = { query: () => Promise.reject(new Error('banco fora do ar')) } as never;
    await expect(recordAudit(broken, { event: 'logout' })).resolves.toBeUndefined();
    expect(await events()).toHaveLength(0);
  });

  it('a API só grava na auditoria: não consegue ler nem alterar o que já foi gravado', async () => {
    await recordAudit(db.appPool, { event: 'logout' });
    await expect(db.appPool.query('select * from audit_log')).rejects.toThrow(/permission denied/);
    await expect(db.appPool.query(`update audit_log set event = 'x'`)).rejects.toThrow(/permission denied/);
    await expect(db.appPool.query('delete from audit_log')).rejects.toThrow(/permission denied/);
  });
});

describe('eventos nas rotas', () => {
  it('cadastro gera register com o usuário e o IP', async () => {
    const reg = await register();
    expect(await events()).toEqual([{ event: 'register', user_id: reg.json().id, ip: '10.9.8.7', meta: {} }]);
  });

  it('login certo gera login_success; senha errada gera login_failure com o usuário', async () => {
    const reg = await register();
    await login(registration.password);
    await login('senha-errada-123');
    const list = (await events()).slice(1);
    expect(list.map((e) => [e.event, e.user_id, e.meta])).toEqual([
      ['login_success', reg.json().id, {}],
      ['login_failure', reg.json().id, { reason: 'wrong_password' }],
    ]);
  });

  it('e-mail desconhecido gera login_failure sem usuário e sem o e-mail', async () => {
    await login('qualquer-coisa-1', app, 'ninguem@exemplo.com');
    expect(await events()).toEqual([
      { event: 'login_failure', user_id: null, ip: '10.9.8.7', meta: { reason: 'unknown_email' } },
    ]);
  });

  it('a 5ª falha gera account_locked uma única vez; a seguinte é login_failure por conta bloqueada', async () => {
    const reg = await register();
    for (let i = 0; i < 6; i++) await login('senha-errada-123');
    expect(await names()).toEqual([
      'register',
      'login_failure', 'login_failure', 'login_failure', 'login_failure', 'login_failure',
      'account_locked',
      'login_failure',
    ]);
    const all = await events();
    expect(all[6]).toMatchObject({ event: 'account_locked', user_id: reg.json().id });
    expect(all[7]!.meta).toEqual({ reason: 'locked' });
  });

  it('logout gera logout com o usuário', async () => {
    const ana = await signUp(app, 'bia@exemplo.com');
    await call(ana, 'POST', '/auth/logout');
    expect((await events()).filter((e) => e.event === 'logout')).toMatchObject([{ user_id: ana.id }]);
  });

  it('reuso de refresh gera refresh_reuse_detected com o dono da sessão', async () => {
    const reg = await register();
    const cookies = (r: Awaited<ReturnType<typeof register>>) => ({
      access: r.cookies.find((c) => c.name === 'access')!.value,
      refresh: r.cookies.find((c) => c.name === 'refresh')!.value,
      csrf: r.cookies.find((c) => c.name === 'csrf')!.value,
    });
    const old = cookies(reg);
    const refresh = (c: typeof old) =>
      app.inject({ method: 'POST', url: '/auth/refresh', cookies: c, headers: { 'x-csrf-token': c.csrf } });
    expect((await refresh(old)).statusCode).toBe(200);
    // Fora da janela de tolerância a repetição é roubo.
    await db.adminPool.query("update refresh_tokens set revoked_at = now() - interval '5 minutes' where replaced_by is not null");
    expect((await refresh(old)).statusCode).toBe(401);
    expect((await events()).filter((e) => e.event === 'refresh_reuse_detected')).toMatchObject([
      { user_id: reg.json().id },
    ]);
  });

  it('nenhuma linha de auditoria contém senha, e-mail, token ou cookie', async () => {
    const reg = await register();
    const access = reg.cookies.find((c) => c.name === 'access')!.value;
    const refresh = reg.cookies.find((c) => c.name === 'refresh')!.value;
    await login(registration.password);
    for (let i = 0; i < 6; i++) await login('senha-errada-123');
    await login('qualquer-coisa-1', app, 'ninguem@exemplo.com');
    const dump = JSON.stringify(await events());
    for (const secret of ['senha-bem-longa', 'senha-errada', 'exemplo.com', access, refresh]) {
      expect(dump).not.toContain(secret);
    }
  });
});

describe('429 gera rate_limited', () => {
  let redis: Redis;
  let limited: FastifyInstance;

  beforeAll(async () => {
    redis = new Redis(REDIS_URL, { db: TEST_DB });
    limited = await buildApp({ config: loadApiConfig(testEnv), pool: db.appPool, redis });
  });

  beforeEach(async () => {
    await redis.flushdb();
  });

  afterAll(async () => {
    await limited.close();
    await redis.quit();
  });

  it('registra o bloqueio uma vez por janela, não uma linha por requisição barrada', async () => {
    for (let i = 0; i < 10; i++) await login('senha-errada-123', limited, 'ninguem@exemplo.com', '10.5.5.5');
    const all = await events();
    expect(all.filter((e) => e.event === 'login_failure')).toHaveLength(5);
    const limitedRows = all.filter((e) => e.event === 'rate_limited');
    expect(limitedRows).toEqual([
      { event: 'rate_limited', user_id: null, ip: '10.5.5.5', meta: { route: '/auth/login', rule: 'ip' } },
    ]);
  });
});
