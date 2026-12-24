import type { FastifyInstance } from 'fastify';
import { Redis } from 'ioredis';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { loadApiConfig } from '../config.js';
import { setupTestDb, type TestDb } from '../db/test-db.js';

const REDIS_URL = process.env.TEST_REDIS_URL ?? 'redis://localhost:6379';
const TEST_DB = 2;

const env = {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgres://x:x@localhost:5432/x',
  WORKER_DATABASE_URL: 'postgres://x:x@localhost:5432/x',
  REDIS_URL,
  MASTER_KEY: Buffer.alloc(32, 7).toString('base64'),
  JWT_SECRET: 'segredo-de-teste-com-mais-de-32-caracteres',
  WEB_ORIGIN: 'https://lembra.exemplo.com',
  VAPID_PUBLIC_KEY: 'pub',
  VAPID_PRIVATE_KEY: 'priv',
  VAPID_SUBJECT: 'mailto:contato@exemplo.com',
};

let db: TestDb;
let redis: Redis;
let app: FastifyInstance;
let proxied: FastifyInstance;

const wrong = { email: 'ninguem@exemplo.com', password: 'senha-errada-123' };

function login(a: FastifyInstance, remoteAddress: string, body: object = wrong, headers: Record<string, string> = {}) {
  return a.inject({ method: 'POST', url: '/auth/login', payload: body, remoteAddress, headers });
}

beforeAll(async () => {
  db = await setupTestDb();
  redis = new Redis(REDIS_URL, { db: TEST_DB });
  app = await buildApp({ config: loadApiConfig(env), pool: db.appPool, redis });
  proxied = await buildApp({
    config: loadApiConfig({ ...env, TRUST_PROXY: 'true' }),
    pool: db.appPool,
    redis,
  });
});

beforeEach(async () => {
  await redis.flushdb();
  await db.adminPool.query('truncate users cascade');
});

afterAll(async () => {
  await app.close();
  await proxied.close();
  await redis.quit();
  await db.close();
});

describe('login', () => {
  it('a 6ª tentativa no mesmo minuto recebe 429 com Retry-After', async () => {
    for (let i = 0; i < 5; i++) expect((await login(app, '10.0.0.1')).statusCode).toBe(401);
    const res = await login(app, '10.0.0.1');
    expect(res.statusCode).toBe(429);
    const retry = Number(res.headers['retry-after']);
    expect(retry).toBeGreaterThan(0);
    expect(retry).toBeLessThanOrEqual(60);
    expect(res.json()).toEqual({ message: `Muitas tentativas. Tente de novo em ${retry} segundos.` });
  });

  it('outro IP não é afetado pelo bloqueio do primeiro', async () => {
    for (let i = 0; i < 6; i++) await login(app, '10.0.0.1');
    expect((await login(app, '10.0.0.2')).statusCode).toBe(401);
  });

  it('cabeçalho X-Forwarded-For falso não burla o limite quando trustProxy está desligado', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) {
      const res = await login(app, '10.0.0.1', wrong, { 'x-forwarded-for': `203.0.113.${i + 1}` });
      statuses.push(res.statusCode);
    }
    expect(statuses).toEqual([401, 401, 401, 401, 401, 429]);
  });

  it('com trustProxy ligado, cada IP de X-Forwarded-For tem o próprio limite', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) {
      const res = await login(proxied, '10.0.0.1', wrong, { 'x-forwarded-for': `203.0.113.${i + 1}` });
      statuses.push(res.statusCode);
    }
    expect(statuses).toEqual([401, 401, 401, 401, 401, 401]);
  });

  it('o mesmo e-mail é limitado a 10 por hora, mesmo vindo de IPs diferentes', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) {
      const res = await login(proxied, '10.0.0.1', wrong, { 'x-forwarded-for': `203.0.113.${i + 1}` });
      statuses.push(res.statusCode);
    }
    expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
    expect(statuses[10]).toBe(429);
  });

  it('o limite por e-mail ignora maiúsculas e espaços', async () => {
    for (let i = 0; i < 10; i++) {
      const email = i % 2 ? ' NINGUEM@Exemplo.com ' : 'ninguem@exemplo.com';
      await login(proxied, '10.0.0.1', { ...wrong, email }, { 'x-forwarded-for': `203.0.113.${i + 1}` });
    }
    const res = await login(proxied, '10.0.0.1', wrong, { 'x-forwarded-for': '203.0.113.99' });
    expect(res.statusCode).toBe(429);
  });

  it('nenhum e-mail fica em claro nas chaves do Redis', async () => {
    await login(app, '10.0.0.1');
    const keys = await redis.keys('*');
    expect(keys.length).toBeGreaterThan(0);
    expect(keys.join('\n')).not.toContain('ninguem');
  });
});

describe('cadastro', () => {
  it('permite 3 por hora por IP e bloqueia o 4º', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) {
      const res = await app.inject({
        method: 'POST',
        url: '/auth/register',
        remoteAddress: '10.0.0.1',
        payload: { email: `u${i}@exemplo.com`, password: 'Senha-bem-longa-1', timezone: 'UTC' },
      });
      statuses.push(res.statusCode);
    }
    expect(statuses).toEqual([201, 201, 201, 429]);
  });
});

describe('limite global e por usuário', () => {
  it('120 requisições por minuto por IP; a 121ª recebe 429', async () => {
    let last = 0;
    for (let i = 0; i < 121; i++) {
      last = (await app.inject({ method: 'GET', url: '/health', remoteAddress: '10.0.0.9' })).statusCode;
      if (i < 120) expect(last).toBe(200);
    }
    expect(last).toBe(429);
  });

  it('usuário autenticado tem 60 por minuto, mesmo trocando de IP; outro usuário não é afetado', async () => {
    const make = async (email: string, ip: string) => {
      const res = await app.inject({
        method: 'POST',
        url: '/auth/register',
        remoteAddress: ip,
        payload: { email, password: 'Senha-bem-longa-1', timezone: 'UTC' },
      });
      return { access: res.cookies.find((c) => c.name === 'access')!.value };
    };
    const ana = await make('ana@exemplo.com', '10.1.0.1');
    const bia = await make('bia@exemplo.com', '10.1.0.2');

    const me = (s: { access: string }, i: number) =>
      app.inject({ method: 'GET', url: '/me', cookies: { access: s.access }, remoteAddress: `10.2.${Math.floor(i / 100)}.${i % 100}` });

    for (let i = 0; i < 60; i++) expect((await me(ana, i)).statusCode).toBe(200);
    expect((await me(ana, 60)).statusCode).toBe(429);
    expect((await me(bia, 61)).statusCode).toBe(200);
  });
});

describe('Redis fora do ar', () => {
  it('/auth/login recebe 503 (falha fechada) e /health continua 200 (falha aberta)', async () => {
    const dead = new Redis(REDIS_URL, {
      db: TEST_DB,
      lazyConnect: true,
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
    });
    await dead.connect();
    dead.disconnect();
    const broken = await buildApp({ config: loadApiConfig(env), pool: db.appPool, redis: dead });
    try {
      const l = await login(broken, '10.0.0.1');
      expect(l.statusCode).toBe(503);
      expect(l.json()).toEqual({ message: 'Serviço temporariamente indisponível.' });
      expect((await broken.inject({ method: 'GET', url: '/health' })).statusCode).toBe(200);
      expect((await broken.inject({ method: 'GET', url: '/me' })).statusCode).toBe(401);
    } finally {
      await broken.close();
    }
  });
});
