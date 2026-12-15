import type { FastifyPluginAsync } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import type { Config } from '../config.js';
import { issueSession, InvalidRefreshError, revokeFamilyByToken, rotateRefresh } from './sessions.js';
import {
  authenticate,
  EmailTakenError,
  InvalidCredentialsError,
  InvalidTimezoneError,
  normalizeEmail,
  registerUser,
  WeakPasswordError,
} from './users.js';

// O limite de tamanho evita gastar CPU e memória do argon2 com senhas gigantes.
const password = z.string().max(256);

const registerBody = z.object({
  email: z.string().trim().max(254).pipe(z.email()),
  password,
  timezone: z.string().min(1).max(64),
});

const loginBody = z.object({
  email: z.string().trim().max(254).min(1),
  password,
});

type UserRow = { id: string; email: string; timezone: string };

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

export const authRoutes: FastifyPluginAsync<{ config: Config; pool: Pool }> = async (
  app,
  { config, pool },
) => {
  app.post(
    '/auth/register',
    { config: { rateLimit: { limit: 3, windowMs: HOUR, by: 'ip', failClosed: true } } },
    async (request, reply) => {
    const body = registerBody.safeParse(request.body);
    if (!body.success) {
      return reply.code(422).send({ message: 'Dados inválidos.' });
    }
    try {
      const { id } = await registerUser(pool, config.masterKey, body.data);
      app.setSessionCookies(reply, await issueSession(pool, config, id, new Date()));
      return reply.code(201).send({
        id,
        email: normalizeEmail(body.data.email),
        timezone: body.data.timezone,
      });
    } catch (err) {
      if (err instanceof EmailTakenError) return reply.code(409).send({ message: err.message });
      if (err instanceof WeakPasswordError || err instanceof InvalidTimezoneError) {
        return reply.code(422).send({ message: err.message });
      }
      throw err;
    }
  });

  app.post(
    '/auth/login',
    {
      config: {
        rateLimit: [
          { limit: 5, windowMs: MINUTE, by: 'ip', failClosed: true },
          { limit: 10, windowMs: HOUR, by: 'email', failClosed: true },
        ],
      },
    },
    async (request, reply) => {
    const body = loginBody.safeParse(request.body);
    if (!body.success) {
      return reply.code(422).send({ message: 'Dados inválidos.' });
    }
    try {
      const now = new Date();
      const { id } = await authenticate(pool, body.data, now);
      app.setSessionCookies(reply, await issueSession(pool, config, id, now));
      return reply.code(200).send({ id });
    } catch (err) {
      if (err instanceof InvalidCredentialsError) {
        return reply.code(401).send({ message: err.message });
      }
      throw err;
    }
  });

  app.post(
    '/auth/refresh',
    {
      preHandler: app.requireCsrf,
      config: { rateLimit: { limit: 30, windowMs: MINUTE, by: 'ip', failClosed: true } },
    },
    async (request, reply) => {
    const token = request.cookies.refresh;
    if (!token) {
      return reply.code(401).send({ message: 'Sessão inválida ou expirada.' });
    }
    try {
      const { userId, tokens } = await rotateRefresh(pool, config, token, new Date());
      app.setSessionCookies(reply, tokens);
      return reply.code(200).send({ id: userId });
    } catch (err) {
      if (err instanceof InvalidRefreshError) {
        app.clearSessionCookies(reply);
        return reply.code(401).send({ message: err.message });
      }
      throw err;
    }
  });

  // Só o CSRF é exigido: quem está com o token de acesso vencido ainda precisa conseguir sair.
  app.post(
    '/auth/logout',
    {
      preHandler: app.requireCsrf,
      config: { rateLimit: { limit: 30, windowMs: MINUTE, by: 'ip', failClosed: true } },
    },
    async (request, reply) => {
    const token = request.cookies.refresh;
    if (token) await revokeFamilyByToken(pool, token);
    app.clearSessionCookies(reply);
    return reply.code(204).send();
  });

  app.get('/me', { preHandler: app.requireAuth }, async (request, reply) => {
    const r = await pool.query<UserRow>('select id, email, timezone from users where id = $1', [
      request.userId,
    ]);
    const user = r.rows[0];
    if (!user) {
      return reply.code(401).send({ message: 'Sessão inválida ou expirada.' });
    }
    return { id: user.id, email: user.email, timezone: user.timezone };
  });
};
