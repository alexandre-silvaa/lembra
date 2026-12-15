import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { createPool } from './pool.js';
import { provisionDatabase } from './provision.js';

export type TestDb = {
  readonly adminPool: pg.Pool;
  readonly appPool: pg.Pool;
  readonly workerPool: pg.Pool;
  readonly appUrl: string;
  readonly workerUrl: string;
  close(): Promise<void>;
};

export const ADMIN_URL =
  process.env.TEST_DATABASE_ADMIN_URL ?? 'postgres://postgres:postgres@localhost:5432/postgres';
export const TEST_APP_PASSWORD = 'lembra_app_test';
export const TEST_WORKER_PASSWORD = 'lembra_worker_test';
// Os papéis são do servidor inteiro: arquivos de teste em paralelo não podem criá-los ao mesmo tempo.
const ROLES_LOCK = 727274;

export function urlFor(base: string, database: string, user?: string, password?: string): string {
  const u = new URL(base);
  u.pathname = `/${database}`;
  if (user) u.username = user;
  if (password) u.password = password;
  return u.toString();
}

/** Serializa o que cria ou altera papéis: eles são do servidor inteiro, não de um banco. */
export async function withRolesLock<T>(fn: () => Promise<T>): Promise<T> {
  const root = new pg.Pool({ connectionString: ADMIN_URL, max: 1 });
  try {
    await root.query('select pg_advisory_lock($1)', [ROLES_LOCK]);
    try {
      return await fn();
    } finally {
      await root.query('select pg_advisory_unlock($1)', [ROLES_LOCK]);
    }
  } finally {
    await root.end();
  }
}

/** Cria um banco novo e migrado, com os papéis lembra_app e lembra_worker já com login. */
export async function setupTestDb(): Promise<TestDb> {
  const name = `lembra_test_${randomBytes(6).toString('hex')}`;
  const root = new pg.Pool({ connectionString: ADMIN_URL, max: 1 });
  await root.query(`create database ${name}`);

  const adminUrl = urlFor(ADMIN_URL, name);
  await withRolesLock(() => provisionDatabase(adminUrl, { app: TEST_APP_PASSWORD, worker: TEST_WORKER_PASSWORD }));

  const appUrl = urlFor(ADMIN_URL, name, 'lembra_app', TEST_APP_PASSWORD);
  const workerUrl = urlFor(ADMIN_URL, name, 'lembra_worker', TEST_WORKER_PASSWORD);
  const adminPool = createPool(adminUrl);
  const appPool = createPool(appUrl);
  const workerPool = createPool(workerUrl);

  return {
    adminPool,
    appPool,
    workerPool,
    appUrl,
    workerUrl,
    async close() {
      await Promise.all([adminPool.end(), appPool.end(), workerPool.end()]);
      await root.query(`drop database if exists ${name} with (force)`);
      await root.end();
    },
  };
}
