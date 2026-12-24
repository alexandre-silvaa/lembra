import type { FastifyPluginAsync } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import type { ApiConfig } from '../config.js';
import { withUser } from '../db/pool.js';
import { validationFailed } from '../http.js';

export const MAX_SUBSCRIPTIONS_PER_USER = 10;

/**
 * O worker faz POST na URL que o usuário registra; aceitar qualquer https permitiria apontá-lo
 * para a rede interna (SSRF cego). Só os serviços de push dos navegadores passam.
 */
const ALLOWED_PUSH_HOSTS = ['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'web.push.apple.com'];
const ALLOWED_PUSH_SUFFIXES = ['.notify.windows.com'];

export function isAllowedPushEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '' || url.port !== '') {
    return false;
  }
  const host = url.hostname.toLowerCase();
  return ALLOWED_PUSH_HOSTS.includes(host) || ALLOWED_PUSH_SUFFIXES.some((suffix) => host.endsWith(suffix));
}

const endpoint = z.string().max(2048).refine(isAllowedPushEndpoint);

const subscribeBody = z.object({
  endpoint,
  keys: z.object({
    p256dh: z.string().min(1).max(200),
    auth: z.string().min(1).max(100),
  }),
});

const unsubscribeBody = z.object({ endpoint: z.string().max(2048) });

export const pushRoutes: FastifyPluginAsync<{ config: ApiConfig; pool: Pool }> = async (app, { config, pool }) => {
  const auth = { preHandler: app.requireAuth };

  app.get('/push/vapid-public-key', auth, async () => ({ publicKey: config.vapid.publicKey }));

  app.post('/push/subscriptions', auth, async (request, reply) => {
    const body = subscribeBody.safeParse(request.body);
    if (!body.success) return validationFailed(reply, body.error);
    const { endpoint: url, keys } = body.data;

    const limited = await withUser(pool, request.userId, async (client) => {
      // A RLS mostra só as assinaturas do próprio usuário.
      const own = await client.query<{ total: number; has: boolean }>(
        'select count(*)::int as total, coalesce(bool_or(endpoint = $1), false) as has from push_subscriptions',
        [url],
      );
      const { total, has } = own.rows[0]!;
      if (!has && total >= MAX_SUBSCRIPTIONS_PER_USER) return true;
      // A função transfere para este usuário um endpoint que era de outro (navegador compartilhado).
      await client.query('select claim_push_subscription($1, $2, $3)', [url, keys.p256dh, keys.auth]);
      return false;
    });

    if (limited) {
      return reply.code(422).send({
        message: `Limite de ${MAX_SUBSCRIPTIONS_PER_USER} aparelhos atingido. Remova um para adicionar outro.`,
      });
    }
    return reply.code(204).send();
  });

  app.delete('/push/subscriptions', auth, async (request, reply) => {
    const body = unsubscribeBody.safeParse(request.body);
    if (!body.success) return validationFailed(reply, body.error);

    const removed = await withUser(pool, request.userId, async (client) => {
      const r = await client.query('delete from push_subscriptions where endpoint = $1', [body.data.endpoint]);
      return (r.rowCount ?? 0) > 0;
    });
    return removed ? reply.code(204).send() : reply.code(404).send({ message: 'Assinatura não encontrada.' });
  });
};
