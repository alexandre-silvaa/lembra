import type { FastifyPluginAsync, FastifyReply } from 'fastify';
import type { Pool } from 'pg';
import type { ApiConfig } from '../config.js';
import { invalidField, validationFailed } from '../http.js';
import { ACTION_SNOOZE_MINUTES, InvalidActionTokenError, verifyActionToken } from './action-token.js';
import {
  completeReminder,
  createReminder,
  deleteReminder,
  getReminder,
  listReminders,
  snoozeReminder,
  updateReminder,
  type RepoContext,
} from './repository.js';
import {
  actionBody,
  createBody,
  decodeCursor,
  isUuid,
  listQuery,
  PAST_MESSAGE,
  PAST_TOLERANCE_MS,
  patchBody,
  snoozeBody,
} from './schemas.js';
import { InvalidScheduleError } from './schedule.js';

const notFound = (reply: FastifyReply) => reply.code(404).send({ message: 'Lembrete não encontrado.' });
const isPast = (dueAt: Date, now: Date) => dueAt.getTime() < now.getTime() - PAST_TOLERANCE_MS;

export const reminderRoutes: FastifyPluginAsync<{ config: ApiConfig; pool: Pool }> = async (
  app,
  { config, pool },
) => {
  const ctx: RepoContext = { pool, masterKey: config.masterKey };
  const auth = { preHandler: app.requireAuth };

  app.post('/reminders', auth, async (request, reply) => {
    const body = createBody.safeParse(request.body);
    if (!body.success) return validationFailed(reply, body.error);
    if (isPast(body.data.dueAt, new Date())) return reply.code(422).send({ message: PAST_MESSAGE });
    try {
      return reply.code(201).send(await createReminder(ctx, request.userId, body.data));
    } catch (err) {
      if (err instanceof InvalidScheduleError) return reply.code(422).send({ message: err.message });
      throw err;
    }
  });

  app.get('/reminders', auth, async (request, reply) => {
    const query = listQuery.safeParse(request.query);
    if (!query.success) return validationFailed(reply, query.error);
    let cursor = null;
    if (query.data.cursor !== undefined) {
      cursor = decodeCursor(query.data.cursor);
      if (!cursor) return invalidField(reply, 'cursor', 'invalid_cursor');
    }
    return listReminders(ctx, request.userId, query.data.status, query.data.limit, cursor);
  });

  app.get<{ Params: { id: string } }>('/reminders/:id', auth, async (request, reply) => {
    if (!isUuid(request.params.id)) return notFound(reply);
    const reminder = await getReminder(ctx, request.userId, request.params.id);
    return reminder ?? notFound(reply);
  });

  app.patch<{ Params: { id: string } }>('/reminders/:id', auth, async (request, reply) => {
    if (!isUuid(request.params.id)) return notFound(reply);
    const body = patchBody.safeParse(request.body);
    if (!body.success) return validationFailed(reply, body.error);
    if (body.data.dueAt && isPast(body.data.dueAt, new Date())) {
      return reply.code(422).send({ message: PAST_MESSAGE });
    }
    try {
      const reminder = await updateReminder(ctx, request.userId, request.params.id, body.data);
      return reminder ?? notFound(reply);
    } catch (err) {
      if (err instanceof InvalidScheduleError) return reply.code(422).send({ message: err.message });
      throw err;
    }
  });

  app.delete<{ Params: { id: string } }>('/reminders/:id', auth, async (request, reply) => {
    if (!isUuid(request.params.id)) return notFound(reply);
    const deleted = await deleteReminder(ctx, request.userId, request.params.id);
    return deleted ? reply.code(204).send() : notFound(reply);
  });

  app.post<{ Params: { id: string } }>('/reminders/:id/complete', auth, async (request, reply) => {
    if (!isUuid(request.params.id)) return notFound(reply);
    const reminder = await completeReminder(ctx, request.userId, request.params.id, new Date());
    return reminder ?? notFound(reply);
  });

  app.post<{ Params: { id: string } }>('/reminders/:id/snooze', auth, async (request, reply) => {
    if (!isUuid(request.params.id)) return notFound(reply);
    const body = snoozeBody.safeParse(request.body);
    if (!body.success) return validationFailed(reply, body.error);
    const result = await snoozeReminder(ctx, request.userId, request.params.id, body.data.minutes, new Date());
    if (result === null) return notFound(reply);
    if (result === 'conflict') {
      return reply.code(409).send({ message: 'Este lembrete já foi concluído.' });
    }
    return result;
  });

  // Ações da notificação: o service worker não tem cookie nem CSRF com o app fechado.
  // A autorização é o token assinado (24 h, só adiar e concluir, só aquele lembrete).
  app.post(
    '/actions',
    { config: { rateLimit: { limit: 30, windowMs: 60_000, by: 'ip' } } },
    async (request, reply) => {
      const body = actionBody.safeParse(request.body);
      if (!body.success) return validationFailed(reply, body.error);

      const now = new Date();
      let claims;
      try {
        claims = verifyActionToken(config.jwtSecret, body.data.token, now);
      } catch (err) {
        if (!(err instanceof InvalidActionTokenError)) throw err;
        return reply.code(401).send({ message: 'Ação expirada. Abra o lembra.' });
      }

      if (body.data.action === 'complete') {
        const done = await completeReminder(ctx, claims.userId, claims.reminderId, now);
        return done ?? notFound(reply);
      }
      const result = await snoozeReminder(ctx, claims.userId, claims.reminderId, ACTION_SNOOZE_MINUTES, now);
      if (result === null) return notFound(reply);
      if (result === 'conflict') return reply.code(409).send({ message: 'Este lembrete já foi concluído.' });
      return result;
    },
  );
};
