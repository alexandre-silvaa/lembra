import type { FastifyPluginAsync, FastifyReply } from 'fastify';
import type { Pool } from 'pg';
import type { Config } from '../config.js';
import { invalidField, validationFailed } from '../http.js';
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
  createBody,
  decodeCursor,
  isUuid,
  listQuery,
  PAST_MESSAGE,
  PAST_TOLERANCE_MS,
  patchBody,
  snoozeBody,
} from './schemas.js';

const notFound = (reply: FastifyReply) => reply.code(404).send({ message: 'Lembrete não encontrado.' });
const isPast = (dueAt: Date, now: Date) => dueAt.getTime() < now.getTime() - PAST_TOLERANCE_MS;

export const reminderRoutes: FastifyPluginAsync<{ config: Config; pool: Pool }> = async (
  app,
  { config, pool },
) => {
  const ctx: RepoContext = { pool, masterKey: config.masterKey };
  const auth = { preHandler: app.requireAuth };

  app.post('/reminders', auth, async (request, reply) => {
    const body = createBody.safeParse(request.body);
    if (!body.success) return validationFailed(reply, body.error);
    if (isPast(body.data.dueAt, new Date())) return reply.code(422).send({ message: PAST_MESSAGE });
    return reply.code(201).send(await createReminder(ctx, request.userId, body.data));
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
    const reminder = await updateReminder(ctx, request.userId, request.params.id, body.data);
    return reminder ?? notFound(reply);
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
};
