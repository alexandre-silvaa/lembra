import { randomUUID } from 'node:crypto';
import { Redis } from 'ioredis';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createSlidingWindowLimiter } from './rate-limit.js';

const REDIS_URL = process.env.TEST_REDIS_URL ?? 'redis://localhost:6379';
// Cada arquivo de teste usa o próprio banco do Redis; assim o flushdb não interfere nos outros.
const TEST_DB = 1;

let redis: Redis;
const lim = () => createSlidingWindowLimiter(redis);
const key = () => `teste:${randomUUID()}`;

beforeAll(() => {
  redis = new Redis(REDIS_URL, { db: TEST_DB });
});

beforeEach(async () => {
  await redis.flushdb();
});

afterAll(async () => {
  await redis.quit();
});

describe('createSlidingWindowLimiter', () => {
  it('permite até o limite e bloqueia a próxima chamada com retryAfterSec > 0', async () => {
    const k = key();
    for (let i = 0; i < 3; i++) expect((await lim().consume(k, 3, 60_000)).allowed).toBe(true);
    const r = await lim().consume(k, 3, 60_000);
    expect(r.allowed).toBe(false);
    expect(r.remaining).toBe(0);
    expect(r.retryAfterSec).toBeGreaterThan(0);
    expect(r.retryAfterSec).toBeLessThanOrEqual(60);
  });

  it('conta as chamadas restantes', async () => {
    const k = key();
    expect((await lim().consume(k, 3, 60_000)).remaining).toBe(2);
    expect((await lim().consume(k, 3, 60_000)).remaining).toBe(1);
    expect((await lim().consume(k, 3, 60_000)).remaining).toBe(0);
  });

  it('a janela desliza: depois do tempo a chave volta a permitir', async () => {
    const k = key();
    const t0 = Date.now();
    await lim().consume(k, 2, 10_000, t0);
    await lim().consume(k, 2, 10_000, t0 + 1_000);
    expect((await lim().consume(k, 2, 10_000, t0 + 2_000)).allowed).toBe(false);
    // a primeira chamada saiu da janela; a segunda ainda está dentro
    expect((await lim().consume(k, 2, 10_000, t0 + 10_500)).allowed).toBe(true);
    expect((await lim().consume(k, 2, 10_000, t0 + 10_600)).allowed).toBe(false);
  });

  it('o tempo de espera vem da chamada mais antiga da janela', async () => {
    const k = key();
    const t0 = Date.now();
    await lim().consume(k, 2, 10_000, t0);
    await lim().consume(k, 2, 10_000, t0 + 4_000);
    const r = await lim().consume(k, 2, 10_000, t0 + 5_000);
    expect(r.allowed).toBe(false);
    expect(r.retryAfterSec).toBe(5); // a mais antiga sai da janela em t0 + 10 s
  });

  it('chamadas bloqueadas não prolongam o bloqueio', async () => {
    const k = key();
    const t0 = Date.now();
    await lim().consume(k, 1, 10_000, t0);
    for (let i = 1; i <= 5; i++) await lim().consume(k, 1, 10_000, t0 + i * 1_000);
    expect((await lim().consume(k, 1, 10_000, t0 + 10_500)).allowed).toBe(true);
  });

  it('chaves diferentes não interferem entre si', async () => {
    const a = key();
    const b = key();
    await lim().consume(a, 1, 60_000);
    expect((await lim().consume(a, 1, 60_000)).allowed).toBe(false);
    expect((await lim().consume(b, 1, 60_000)).allowed).toBe(true);
  });

  it('é atômico: 30 chamadas simultâneas com limite 5 liberam exatamente 5', async () => {
    const k = key();
    const results = await Promise.all(Array.from({ length: 30 }, () => lim().consume(k, 5, 60_000)));
    expect(results.filter((r) => r.allowed)).toHaveLength(5);
  });

  it('a chave expira sozinha no Redis (não acumula lixo)', async () => {
    const k = key();
    await lim().consume(k, 5, 60_000);
    const ttl = await redis.pttl(k);
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(60_000);
  });
});
