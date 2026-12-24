import type { FastifyInstance } from 'fastify';

/** Apoio só de testes: variáveis mínimas para loadApiConfig, cadastro de usuários e chamadas autenticadas. */
export const testEnv = {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgres://x:x@localhost:5432/x',
  WORKER_DATABASE_URL: 'postgres://x:x@localhost:5432/x',
  REDIS_URL: 'redis://localhost:6379',
  MASTER_KEY: Buffer.alloc(32, 7).toString('base64'),
  JWT_SECRET: 'segredo-de-teste-com-mais-de-32-caracteres',
  WEB_ORIGIN: 'https://lembra.exemplo.com',
  VAPID_PUBLIC_KEY: 'chave-publica-vapid-de-teste',
  VAPID_PRIVATE_KEY: 'CHAVE-PRIVADA-VAPID-SECRETA',
  VAPID_SUBJECT: 'mailto:contato@exemplo.com',
};

/** Limitador que sempre permite: estes testes exercitam as rotas, não o limite. */
export const allowAll = { consume: async () => ({ allowed: true, remaining: 99, retryAfterSec: 0 }) };

export type Session = { access: string; csrf: string; id: string };
export type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

export async function signUp(app: FastifyInstance, email: string): Promise<Session> {
  const res = await app.inject({
    method: 'POST',
    url: '/auth/register',
    payload: { email, password: 'Senha-bem-longa-1', timezone: 'America/Sao_Paulo' },
  });
  const cookie = (name: string) => res.cookies.find((c) => c.name === name)!.value;
  return { access: cookie('access'), csrf: cookie('csrf'), id: res.json().id };
}

export function makeCall(app: FastifyInstance) {
  return (s: Session | null, method: Method, url: string, payload?: object, csrf = true) =>
    app.inject({
      method,
      url,
      payload,
      cookies: s ? { access: s.access, csrf: s.csrf } : {},
      headers: s && csrf ? { 'x-csrf-token': s.csrf } : {},
    });
}
