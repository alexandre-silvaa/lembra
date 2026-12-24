import { timingSafeEqual } from 'node:crypto';
import fastifyCookie from '@fastify/cookie';
import type { FastifyReply, FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';
import type { ApiConfig } from '../config.js';
import {
  ACCESS_TTL_MINUTES,
  InvalidAccessTokenError,
  REFRESH_TTL_DAYS,
  verifyAccessToken,
  type SessionTokens,
} from './sessions.js';

declare module 'fastify' {
  interface FastifyRequest {
    userId: string;
  }
  interface FastifyInstance {
    /** preHandler: exige o cookie `access` válido (e o CSRF, em métodos que alteram dados). */
    requireAuth: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
    /** preHandler: exige o cabeçalho `x-csrf-token` igual ao cookie `csrf` (sem exigir login). */
    requireCsrf: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
    setSessionCookies: (reply: FastifyReply, tokens: SessionTokens) => void;
    clearSessionCookies: (reply: FastifyReply) => void;
  }
}

const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function sameValue(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

export const authPlugin = fp<{ config: ApiConfig }>(
  async (app, { config }) => {
    await app.register(fastifyCookie);

    const secure = config.nodeEnv !== 'test';
    const base = { path: '/', sameSite: 'strict', secure } as const;

    app.decorateRequest('userId', '');

    const requireCsrf = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
      const cookie = request.cookies.csrf;
      const header = request.headers['x-csrf-token'];
      if (!cookie || typeof header !== 'string' || !sameValue(cookie, header)) {
        await reply.code(403).send({ message: 'Token CSRF ausente ou inválido.' });
      }
    };

    // Identifica o usuário cedo (sem recusar ninguém): o limitador precisa dele antes das rotas.
    app.addHook('onRequest', async (request) => {
      const token = request.cookies.access;
      if (!token) return;
      try {
        request.userId = verifyAccessToken(config, token, new Date());
      } catch (err) {
        if (!(err instanceof InvalidAccessTokenError)) throw err;
      }
    });

    const requireAuth = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
      if (!request.userId) {
        await reply.code(401).send({ message: 'Sessão inválida ou expirada.' });
        return;
      }
      if (UNSAFE_METHODS.has(request.method)) {
        await requireCsrf(request, reply);
      }
    };

    app.decorate('requireCsrf', requireCsrf);
    app.decorate('requireAuth', requireAuth);

    app.decorate('setSessionCookies', (reply: FastifyReply, tokens: SessionTokens) => {
      reply
        .setCookie('access', tokens.access, {
          ...base,
          httpOnly: true,
          maxAge: ACCESS_TTL_MINUTES * 60,
        })
        .setCookie('refresh', tokens.refresh, {
          ...base,
          httpOnly: true,
          maxAge: REFRESH_TTL_DAYS * 24 * 60 * 60,
        })
        // O front lê este cookie e o devolve no cabeçalho x-csrf-token.
        .setCookie('csrf', tokens.csrf, {
          ...base,
          httpOnly: false,
          maxAge: REFRESH_TTL_DAYS * 24 * 60 * 60,
        });
    });

    app.decorate('clearSessionCookies', (reply: FastifyReply) => {
      for (const name of ['access', 'refresh', 'csrf']) {
        reply.clearCookie(name, { ...base, httpOnly: name !== 'csrf' });
      }
    });
  },
  { name: 'lembra-auth' },
);
