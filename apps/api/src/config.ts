import { z } from 'zod';

const masterKey = z
  .string()
  .refine((v) => Buffer.from(v, 'base64').length === 32, 'MASTER_KEY deve ser base64 de 32 bytes')
  .transform((v) => Buffer.from(v, 'base64'));

const trustProxy = z
  .string()
  .optional()
  .transform((v): boolean | string => {
    if (v === undefined || v === '' || v === 'false') return false;
    if (v === 'true') return true;
    return v;
  });

const sharedSchema = z.object({
  MASTER_KEY: masterKey,
  JWT_SECRET: z.string().min(32),
  VAPID_PUBLIC_KEY: z.string().min(1),
});

const apiSchema = sharedSchema.extend({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1),
  WEB_ORIGIN: z.url(),
  TRUST_PROXY: trustProxy,
});

const workerSchema = sharedSchema.extend({
  WORKER_DATABASE_URL: z.string().min(1),
  VAPID_PRIVATE_KEY: z.string().min(1),
  VAPID_SUBJECT: z.string().min(1),
});

export type ApiConfig = {
  readonly nodeEnv: 'development' | 'test' | 'production';
  readonly port: number;
  readonly databaseUrl: string;
  readonly redisUrl: string;
  readonly masterKey: Buffer;
  readonly jwtSecret: string;
  readonly webOrigin: string;
  readonly trustProxy: boolean | string;
  readonly vapid: { readonly publicKey: string };
};

export type WorkerConfig = {
  readonly databaseUrl: string;
  readonly masterKey: Buffer;
  readonly jwtSecret: string;
  readonly vapid: {
    readonly publicKey: string;
    readonly privateKey: string;
    readonly subject: string;
  };
};

/**
 * Configuração da API. Não pede nem carrega o que é só do worker (a conexão que lê todos os usuários e a
 * chave privada do push): uma API invadida não pode entregar esses segredos. Lança ZodError se inválida.
 */
export function loadApiConfig(env: NodeJS.ProcessEnv): ApiConfig {
  const e = apiSchema.parse(env);
  return {
    nodeEnv: e.NODE_ENV,
    port: e.PORT,
    databaseUrl: e.DATABASE_URL,
    redisUrl: e.REDIS_URL,
    masterKey: e.MASTER_KEY,
    jwtSecret: e.JWT_SECRET,
    webOrigin: e.WEB_ORIGIN,
    trustProxy: e.TRUST_PROXY,
    vapid: { publicKey: e.VAPID_PUBLIC_KEY },
  };
}

/** Configuração do worker. Lança ZodError se inválida. */
export function loadWorkerConfig(env: NodeJS.ProcessEnv): WorkerConfig {
  const e = workerSchema.parse(env);
  return {
    databaseUrl: e.WORKER_DATABASE_URL,
    masterKey: e.MASTER_KEY,
    jwtSecret: e.JWT_SECRET,
    vapid: { publicKey: e.VAPID_PUBLIC_KEY, privateKey: e.VAPID_PRIVATE_KEY, subject: e.VAPID_SUBJECT },
  };
}
