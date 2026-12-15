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

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z.string().min(1),
  WORKER_DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1),
  MASTER_KEY: masterKey,
  JWT_SECRET: z.string().min(32),
  WEB_ORIGIN: z.url(),
  TRUST_PROXY: trustProxy,
  VAPID_PUBLIC_KEY: z.string().min(1),
  VAPID_PRIVATE_KEY: z.string().min(1),
  VAPID_SUBJECT: z.string().min(1),
});

export type Config = {
  readonly nodeEnv: 'development' | 'test' | 'production';
  readonly port: number;
  readonly databaseUrl: string;
  readonly workerDatabaseUrl: string;
  readonly redisUrl: string;
  readonly masterKey: Buffer;
  readonly jwtSecret: string;
  readonly webOrigin: string;
  readonly trustProxy: boolean | string;
  readonly vapid: {
    readonly publicKey: string;
    readonly privateKey: string;
    readonly subject: string;
  };
};

/** Valida as variáveis de ambiente e devolve a configuração tipada. Lança ZodError se inválida. */
export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const e = envSchema.parse(env);
  return {
    nodeEnv: e.NODE_ENV,
    port: e.PORT,
    databaseUrl: e.DATABASE_URL,
    workerDatabaseUrl: e.WORKER_DATABASE_URL,
    redisUrl: e.REDIS_URL,
    masterKey: e.MASTER_KEY,
    jwtSecret: e.JWT_SECRET,
    webOrigin: e.WEB_ORIGIN,
    trustProxy: e.TRUST_PROXY,
    vapid: {
      publicKey: e.VAPID_PUBLIC_KEY,
      privateKey: e.VAPID_PRIVATE_KEY,
      subject: e.VAPID_SUBJECT,
    },
  };
}
