import { describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';

const validEnv = {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgres://lembra_app:x@localhost:5432/lembra',
  WORKER_DATABASE_URL: 'postgres://lembra_worker:x@localhost:5432/lembra',
  REDIS_URL: 'redis://localhost:6379',
  MASTER_KEY: Buffer.alloc(32, 7).toString('base64'),
  JWT_SECRET: 'x'.repeat(32),
  WEB_ORIGIN: 'https://lembra.exemplo.com',
  VAPID_PUBLIC_KEY: 'pub',
  VAPID_PRIVATE_KEY: 'priv',
  VAPID_SUBJECT: 'mailto:contato@exemplo.com',
} satisfies NodeJS.ProcessEnv;

describe('loadConfig', () => {
  it('rejeita MASTER_KEY que não decodifica para 32 bytes', () => {
    expect(() => loadConfig({ ...validEnv, MASTER_KEY: 'curta' })).toThrow();
  });

  it('rejeita variável obrigatória ausente', () => {
    const semBanco = Object.fromEntries(
      Object.entries(validEnv).filter(([chave]) => chave !== 'DATABASE_URL'),
    );
    expect(() => loadConfig(semBanco)).toThrow();
  });

  it('decodifica MASTER_KEY em Buffer de 32 bytes', () => {
    expect(loadConfig(validEnv).masterKey).toHaveLength(32);
  });

  it('rejeita JWT_SECRET com menos de 32 caracteres', () => {
    expect(() => loadConfig({ ...validEnv, JWT_SECRET: 'curto' })).toThrow();
  });

  it('usa padrões seguros: porta 3000 e trustProxy desligado', () => {
    const cfg = loadConfig(validEnv);
    expect(cfg.port).toBe(3000);
    expect(cfg.trustProxy).toBe(false);
  });
});
