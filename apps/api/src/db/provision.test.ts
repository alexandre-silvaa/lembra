import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { alterRoleSql, provisionDatabase } from './provision.js';
import { ADMIN_URL, TEST_APP_PASSWORD, TEST_WORKER_PASSWORD, urlFor, withRolesLock } from './test-db.js';

const name = `lembra_provision_${randomBytes(6).toString('hex')}`;
const passwords = { app: TEST_APP_PASSWORD, worker: TEST_WORKER_PASSWORD };
let root: pg.Pool;

async function canConnect(user: string, password: string): Promise<boolean> {
  const pool = new pg.Pool({ connectionString: urlFor(ADMIN_URL, name, user, password), max: 1 });
  try {
    await pool.query('select 1');
    return true;
  } catch {
    return false;
  } finally {
    await pool.end();
  }
}

beforeAll(async () => {
  root = new pg.Pool({ connectionString: ADMIN_URL, max: 1 });
  await root.query(`create database ${name}`);
});

afterAll(async () => {
  await root.query(`drop database if exists ${name} with (force)`);
  await root.end();
});

describe('provisionDatabase', () => {
  it('migra um banco vazio e habilita o login dos dois papéis com as senhas dadas', async () => {
    await withRolesLock(() => provisionDatabase(urlFor(ADMIN_URL, name), passwords));

    expect(await canConnect('lembra_app', TEST_APP_PASSWORD)).toBe(true);
    expect(await canConnect('lembra_worker', TEST_WORKER_PASSWORD)).toBe(true);
    expect(await canConnect('lembra_app', 'senha-errada')).toBe(false);
    expect(await canConnect('lembra_app', TEST_WORKER_PASSWORD)).toBe(false);

    const admin = new pg.Pool({ connectionString: urlFor(ADMIN_URL, name), max: 1 });
    try {
      const tables = await admin.query(
        `select table_name from information_schema.tables where table_schema = 'public' order by 1`,
      );
      expect(tables.rows.map((r) => r.table_name)).toEqual(
        expect.arrayContaining(['users', 'reminders', 'push_subscriptions', 'refresh_tokens', 'audit_log']),
      );
    } finally {
      await admin.end();
    }
  });

  it('é idempotente: rodar de novo não falha nem perde o acesso', async () => {
    await withRolesLock(() => provisionDatabase(urlFor(ADMIN_URL, name), passwords));
    expect(await canConnect('lembra_app', TEST_APP_PASSWORD)).toBe(true);
  });
});

describe('alterRoleSql', () => {
  it('põe a senha entre aspas como literal, escapando aspas e barras invertidas', () => {
    expect(alterRoleSql('lembra_app', 'abc')).toBe(`alter role lembra_app login password 'abc'`);
    expect(alterRoleSql('lembra_app', `a'b`)).toBe(`alter role lembra_app login password 'a''b'`);
    // Uma tentativa de fechar o literal e injetar outro comando continua sendo só texto de senha.
    expect(alterRoleSql('lembra_worker', `x'; drop table users; --`)).toBe(
      `alter role lembra_worker login password 'x''; drop table users; --'`,
    );
    // Com barra invertida o literal vira E'...' e a barra é duplicada (o pg ainda põe um espaço antes).
    expect(alterRoleSql('lembra_worker', 'a\\b')).toMatch(/password\s+E'a\\\\b'$/);
  });
});
