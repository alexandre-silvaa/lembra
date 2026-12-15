import { createHash } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';
import { normalizeEmail } from '../auth/users.js';
import type { AuditFn } from './audit.js';
import type { Limiter } from './rate-limit.js';

export type RateLimitRule = {
  limit: number;
  windowMs: number;
  by: 'ip' | 'user' | 'email';
  /** Se o Redis falhar: true responde 503; false (padrão) ignora o limite e registra o erro. */
  failClosed?: boolean;
};

declare module 'fastify' {
  interface FastifyContextConfig {
    rateLimit?: RateLimitRule | RateLimitRule[];
  }
}

type Check = { key: string; label: string; limit: number; windowMs: number; failClosed: boolean };

const AUDIT_DEDUPE_MAX_MS = 300_000;

const GLOBAL_PER_IP = { limit: 120, windowMs: 60_000 };
const PER_USER = { limit: 60, windowMs: 60_000 };

/** O e-mail nunca vai em claro para o Redis: a chave usa o hash do e-mail normalizado. */
function emailOf(request: FastifyRequest): string | undefined {
  const body = request.body as { email?: unknown } | null | undefined;
  if (typeof body?.email !== 'string' || body.email.trim() === '') return undefined;
  return createHash('sha256').update(normalizeEmail(body.email)).digest('hex');
}

function identity(request: FastifyRequest, by: RateLimitRule['by']): string | undefined {
  if (by === 'ip') return request.ip;
  if (by === 'user') return request.userId || undefined;
  return emailOf(request);
}

function checksFor(request: FastifyRequest): Check[] {
  const configured = request.routeOptions.config?.rateLimit;
  const rules = configured === undefined ? [] : Array.isArray(configured) ? configured : [configured];
  const routeFailsClosed = rules.some((r) => r.failClosed);

  const checks: Check[] = [
    { key: `rl:ip:${request.ip}`, label: 'global_ip', ...GLOBAL_PER_IP, failClosed: routeFailsClosed },
  ];
  if (request.userId) {
    checks.push({ key: `rl:user:${request.userId}`, label: 'user', ...PER_USER, failClosed: false });
  }
  rules.forEach((rule, index) => {
    const id = identity(request, rule.by);
    if (id === undefined) return;
    checks.push({
      key: `rl:route:${request.method}:${request.routeOptions.url ?? ''}:${index}:${rule.by}:${id}`,
      label: rule.by,
      limit: rule.limit,
      windowMs: rule.windowMs,
      failClosed: rule.failClosed ?? false,
    });
  });
  return checks;
}

/**
 * Roda no preHandler (corpo já lido, para poder limitar por e-mail) e depois do hook que
 * identifica o usuário. A IP vem de `request.ip`, que só olha X-Forwarded-For com trustProxy.
 */
export const rateLimitPlugin = fp<{ limiter: Limiter; audit?: AuditFn }>(
  async (app, { limiter, audit }) => {
    /** Audita o bloqueio uma vez por chave e janela; o próprio limitador faz o dedupe. */
    const auditBlock = async (request: FastifyRequest, check: Check): Promise<void> => {
      if (!audit) return;
      try {
        const first = await limiter.consume(`rl:audit:${check.key}`, 1, Math.min(check.windowMs, AUDIT_DEDUPE_MAX_MS));
        if (!first.allowed) return;
        await audit({
          event: 'rate_limited',
          userId: request.userId || undefined,
          ip: request.ip,
          meta: { route: request.routeOptions.url ?? '', rule: check.label },
        });
      } catch {
        // sem Redis não há dedupe; melhor não auditar do que gravar uma linha por requisição
      }
    };

    app.addHook('preHandler', async (request, reply) => {
      for (const check of checksFor(request)) {
        let result;
        try {
          result = await limiter.consume(check.key, check.limit, check.windowMs);
        } catch (err) {
          if (check.failClosed) {
            return reply.code(503).send({ message: 'Serviço temporariamente indisponível.' });
          }
          request.log.error({ reason: err instanceof Error ? err.message : 'desconhecido' }, 'limitador de requisições indisponível; limite ignorado');
          continue;
        }
        if (!result.allowed) {
          await auditBlock(request, check);
          return reply
            .code(429)
            .header('Retry-After', String(result.retryAfterSec))
            .send({ message: `Muitas tentativas. Tente de novo em ${result.retryAfterSec} segundos.` });
        }
      }
      return undefined;
    });
  },
  { name: 'lembra-rate-limit', dependencies: ['lembra-auth'] },
);
