import { randomUUID } from 'node:crypto';
import type { Redis } from 'ioredis';

export type ConsumeResult = { allowed: boolean; remaining: number; retryAfterSec: number };

export type Limiter = {
  consume(key: string, limit: number, windowMs: number, now?: number): Promise<ConsumeResult>;
};

/**
 * Janela deslizante num sorted set: cada chamada permitida vira um membro com a hora como score.
 * Tudo acontece num único script, então o contador não corre risco de corrida entre requisições.
 * Chamadas bloqueadas não entram no conjunto, logo não prolongam o bloqueio.
 */
const SLIDING_WINDOW_LUA = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local member = ARGV[4]

redis.call('ZREMRANGEBYSCORE', key, '-inf', now - window)
local count = redis.call('ZCARD', key)

if count < limit then
  redis.call('ZADD', key, now, member)
  redis.call('PEXPIRE', key, window)
  return {1, limit - count - 1, 0}
end

local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
return {0, 0, tonumber(oldest[2]) + window - now}
`;

type SlidingWindowRedis = Redis & {
  lembraSlidingWindow(
    key: string,
    now: number,
    windowMs: number,
    limit: number,
    member: string,
  ): Promise<[number, number, number]>;
};

export function createSlidingWindowLimiter(redis: Redis): Limiter {
  redis.defineCommand('lembraSlidingWindow', { numberOfKeys: 1, lua: SLIDING_WINDOW_LUA });
  const client = redis as SlidingWindowRedis;

  return {
    async consume(key, limit, windowMs, now = Date.now()) {
      const [allowed, remaining, retryMs] = await client.lembraSlidingWindow(
        key,
        now,
        windowMs,
        limit,
        randomUUID(),
      );
      return {
        allowed: allowed === 1,
        remaining,
        retryAfterSec: allowed === 1 ? 0 : Math.max(1, Math.ceil(retryMs / 1000)),
      };
    },
  };
}
