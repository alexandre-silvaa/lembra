import { describe, expect, it } from 'vitest';
import { loadApiConfig, loadWorkerConfig } from './config.js';

const shared = {
  MASTER_KEY: Buffer.alloc(32, 7).toString('base64'),
  JWT_SECRET: 'x'.repeat(32),
  VAPID_PUBLIC_KEY: 'pub',
};
const apiEnv: Record<string, string> = {
  ...shared,
  DATABASE_URL: 'postgres://lembra_app:x@localhost:5432/lembra',
  REDIS_URL: 'redis://localhost:6379',
  WEB_ORIGIN: 'https://lembra.exemplo.com',
};
const workerEnv: Record<string, string> = {
  ...shared,
  WORKER_DATABASE_URL: 'postgres://lembra_worker:x@localhost:5432/lembra',
  VAPID_PRIVATE_KEY: 'chave-privada',
  VAPID_SUBJECT: 'mailto:contato@exemplo.com',
};
const without = (env: Record<string, string>, name: string) =>
  Object.fromEntries(Object.entries(env).filter(([key]) => key !== name));

describe('loadApiConfig', () => {
  it('sobe sem os segredos do worker', () => {
    expect(loadApiConfig(apiEnv).databaseUrl).toBe(apiEnv.DATABASE_URL);
  });

  it('não carrega os segredos do worker, mesmo que estejam no ambiente', () => {
    const text = JSON.stringify(loadApiConfig({ ...workerEnv, ...apiEnv }));
    expect(text).not.toContain('lembra_worker');
    expect(text).not.toContain('chave-privada');
  });

  it.each(Object.keys(apiEnv))('recusa a falta de %s e cita o nome dela', (name) => {
    expect(() => loadApiConfig(without(apiEnv, name))).toThrow(name);
  });

  it('usa padrões seguros: porta 3000 e trustProxy desligado', () => {
    expect(loadApiConfig(apiEnv)).toMatchObject({ port: 3000, trustProxy: false, nodeEnv: 'development' });
  });
});

describe('loadWorkerConfig', () => {
  it('sobe sem as variáveis da API', () => {
    expect(loadWorkerConfig(workerEnv)).toMatchObject({
      databaseUrl: workerEnv.WORKER_DATABASE_URL,
      vapid: { publicKey: 'pub', privateKey: 'chave-privada', subject: 'mailto:contato@exemplo.com' },
    });
  });

  it.each(Object.keys(workerEnv))('recusa a falta de %s e cita o nome dela', (name) => {
    expect(() => loadWorkerConfig(without(workerEnv, name))).toThrow(name);
  });
});

describe.each([
  ['loadApiConfig', loadApiConfig, apiEnv],
  ['loadWorkerConfig', loadWorkerConfig, workerEnv],
])('segredos em %s', (_name, load, env) => {
  it('decodifica MASTER_KEY em 32 bytes', () => {
    expect(load(env).masterKey).toHaveLength(32);
  });

  it.each([
    ['MASTER_KEY', 'valor-errado-da-chave'],
    ['JWT_SECRET', 'segredo-curto'],
  ])('recusa %s inválido sem mostrar o valor', (name, value) => {
    let message = '';
    try {
      load({ ...env, [name]: value });
    } catch (err) {
      message = String(err);
    }
    expect(message).toContain(name);
    expect(message).not.toContain(value);
  });
});
