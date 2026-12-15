import Fastify, { type FastifyInstance } from 'fastify';
import type { Redis } from 'ioredis';
import type { Pool } from 'pg';
import { authPlugin } from './auth/plugin.js';
import { authRoutes } from './auth/routes.js';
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

  await app.register(authPlugin, { config: deps.config });
  await app.register(authRoutes, { config: deps.config, pool: deps.pool });

  app.get('/health', async () => ({ status: 'ok' }));

  return app;
}
