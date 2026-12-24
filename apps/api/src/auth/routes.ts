import type { FastifyPluginAsync } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import type { ApiConfig } from '../config.js';
import { withUser } from '../db/pool.js';
import { validationFailed } from '../http.js';
import type { AuditFn } from '../security/audit.js';
import { issueSession, InvalidRefreshError, revokeFamilyByToken, rotateRefresh } from './sessions.js';
import {
  authenticate,
  EmailTakenError,
  InvalidCredentialsError,
  InvalidTimezoneError,
  normalizeEmail,
  registerUser,
  WeakPasswordError,
  isStrongPassword,
} from './users.js';

const logoutBody = z.object({ endpoint: z.string().min(1).max(2048).optional() }).strict();

// O limite de tamanho evita gastar CPU e memória do argon2 com senhas gigantes.
const MAX_PASSWORD_LENGTH = 256;

const registerBody = z.object({
  email: z.string().trim().max(254).pipe(z.email()),
  password: z.string().max(MAX_PASSWORD_LENGTH).refine(isStrongPassword),
  timezone: z.string().min(1).max(64),
});

const loginBody = z.object({
  email: z.string().trim().max(254).min(1),
  password: z.string().max(MAX_PASSWORD_LENGTH),
});

type UserRow = { id: string; email: string; timezone: string };

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

export const authRoutes: FastifyPluginAsync<{ config: ApiConfig; pool: Pool; audit: AuditFn }> = async (
  app,
  { config, pool, audit },
) => {
  app.post(
    '/auth/register',
    { config: { rateLimit: { limit: 3, windowMs: HOUR, by: 'ip', failClosed: true } } },
    async (request, reply) => {
      const body = registerBody.safeParse(request.body);
      if (!body.success) {
        // Só a senha é fraca: a mensagem diz a regra, em vez do genérico.
        const weak = body.error.issues.every((issue) => issue.path[0] === 'password' && issue.code === 'custom');
        return validationFailed(reply, body.error, weak ? new WeakPasswordError().message : undefined);
      }
      try {
        const { id } = await registerUser(pool, config.masterKey, body.data);
        app.setSessionCookies(reply, await issueSession(pool, config, id, new Date()));
        await audit({ event: 'register', userId: id, ip: request.ip });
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
    },
  );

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
      if (!body.success) return validationFailed(reply, body.error);
      try {
        const now = new Date();
        const { id } = await authenticate(pool, body.data, now);
        app.setSessionCookies(reply, await issueSession(pool, config, id, now));
        await audit({ event: 'login_success', userId: id, ip: request.ip });
        return reply.code(200).send({ id });
      } catch (err) {
        if (err instanceof InvalidCredentialsError) {
          const { reason, userId, justLocked } = err.failure;
          await audit({ event: 'login_failure', userId, ip: request.ip, meta: { reason } });
          if (justLocked) await audit({ event: 'account_locked', userId, ip: request.ip });
          return reply.code(401).send({ message: err.message });
        }
        throw err;
      }
    },
  );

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
          if (err.reuseDetected) {
            await audit({ event: 'refresh_reuse_detected', userId: err.userId, ip: request.ip });
          }
          app.clearSessionCookies(reply);
          return reply.code(401).send({ message: err.message });
        }
        throw err;
      }
    },
  );

  // Só o CSRF é exigido: quem está com o token de acesso vencido ainda precisa conseguir sair.
  app.post(
    '/auth/logout',
    {
      preHandler: app.requireCsrf,
      config: { rateLimit: { limit: 30, windowMs: MINUTE, by: 'ip', failClosed: true } },
    },
    async (request, reply) => {
      const token = request.cookies.refresh;
      const body = logoutBody.safeParse(request.body ?? {});
      if (!body.success) return validationFailed(reply, body.error);
      const owner = token ? await revokeFamilyByToken(pool, token) : undefined;
      // Aparelho compartilhado: sem isso os lembretes do usuário que saiu continuariam aparecendo ali.
      // O dono vem do refresh (o access pode ter vencido) e a RLS impede apagar o de outra pessoa.
      if (owner && body.data.endpoint) {
        await withUser(pool, owner, (client) =>
          client.query('delete from push_subscriptions where endpoint = $1', [body.data.endpoint]),
        );
      }
      app.clearSessionCookies(reply);
      await audit({ event: 'logout', userId: request.userId || undefined, ip: request.ip });
      return reply.code(204).send();
    },
  );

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
