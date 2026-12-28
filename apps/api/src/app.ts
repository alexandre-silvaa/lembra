import Fastify, { type FastifyInstance } from 'fastify';
import type { Redis } from 'ioredis';
import type { Pool } from 'pg';
import { authPlugin } from './auth/plugin.js';
import { authRoutes } from './auth/routes.js';
import type { ApiConfig } from './config.js';
import { recordAudit, type AuditFn } from './security/audit.js';
import { BODY_LIMIT_BYTES, loggerOptions, registerHardening } from './security/hardening.js';
import { pushRoutes } from './push/routes.js';
import { reminderRoutes } from './reminders/routes.js';
import { createSlidingWindowLimiter, type Limiter } from './security/rate-limit.js';
import { rateLimitPlugin } from './security/rate-limit-plugin.js';

export type AppDeps = {
  readonly config: ApiConfig;
  readonly pool: Pool;
  readonly redis: Redis;
  /** Padrão: janela deslizante no Redis. Os testes de rotas injetam um limitador que sempre permite. */
  readonly limiter?: Limiter;
  /** Destino alternativo do log (usado em testes para inspecionar o que é registrado). */
  readonly logStream?: NodeJS.WritableStream;
  /** Padrão: grava na tabela audit_log. */
  readonly audit?: AuditFn;
};

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({
    logger: loggerOptions(deps.config, deps.logStream),
    trustProxy: deps.config.trustProxy,
    bodyLimit: BODY_LIMIT_BYTES,
  });
  const audit: AuditFn = deps.audit ?? ((e) => recordAudit(deps.pool, e));

  await registerHardening(app, deps.config);
  await app.register(authPlugin, { config: deps.config });
  await app.register(rateLimitPlugin, {
    limiter: deps.limiter ?? createSlidingWindowLimiter(deps.redis),
    audit,
  });
  await app.register(authRoutes, { config: deps.config, pool: deps.pool, audit });

  await app.register(pushRoutes, { config: deps.config, pool: deps.pool });
  await app.register(reminderRoutes, { config: deps.config, pool: deps.pool });

  app.get('/health', async () => ({ status: 'ok' }));

  return app;
}
