import Fastify, { type FastifyInstance } from 'fastify';
import type { Redis } from 'ioredis';
import type { Pool } from 'pg';
import type { Config } from './config.js';

export type AppDeps = {
  readonly config: Config;
  readonly pool: Pool;
  readonly redis: Redis;
};

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({
    logger: deps.config.nodeEnv !== 'test',
    trustProxy: deps.config.trustProxy,
  });

  app.get('/health', async () => ({ status: 'ok' }));

  return app;
}
