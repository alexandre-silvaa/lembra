import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Redis } from 'ioredis';
import type { Pool } from 'pg';
import { buildApp } from './app.js';
import { loadApiConfig } from './config.js';

const config = loadApiConfig({
  NODE_ENV: 'test',
  DATABASE_URL: 'postgres://lembra_app:x@localhost:5432/lembra',
  WORKER_DATABASE_URL: 'postgres://lembra_worker:x@localhost:5432/lembra',
  REDIS_URL: 'redis://localhost:6379',
  MASTER_KEY: Buffer.alloc(32, 7).toString('base64'),
  JWT_SECRET: 'x'.repeat(32),
  WEB_ORIGIN: 'https://lembra.exemplo.com',
  VAPID_PUBLIC_KEY: 'pub',
  VAPID_PRIVATE_KEY: 'priv',
  VAPID_SUBJECT: 'mailto:contato@exemplo.com',
});

describe('buildApp', () => {
  let app: FastifyInstance;

  afterEach(async () => {
    await app?.close();
  });

  it('GET /health responde 200 {status:"ok"}', async () => {
    app = await buildApp({
      config,
      pool: {} as Pool,
      redis: {} as Redis,
      limiter: { consume: async () => ({ allowed: true, remaining: 99, retryAfterSec: 0 }) },
    });
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok' });
  });
});
