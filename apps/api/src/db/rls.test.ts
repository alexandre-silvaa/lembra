import type { Pool, PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPool, withUser } from './pool.js';
import { setupTestDb, type TestDb } from './test-db.js';

let db: TestDb;
let userA: string;
let userB: string;

async function insertUser(email: string): Promise<string> {
  const r = await db.adminPool.query<{ id: string }>(
    `insert into users (email, password_hash, data_key_enc, timezone)
     values ($1, 'hash', $2, 'UTC') returning id`,
    [email, Buffer.from('chave')],
  );
  return r.rows[0]!.id;
}

function insertReminder(c: Pool | PoolClient, userId: string) {
  return c.query(
    `insert into reminders (user_id, title_enc, due_at, timezone, notify_at)
     values ($1, $2, now(), 'UTC', now()) returning id`,
    [userId, Buffer.from('titulo')],
  );
}

function insertSubscription(c: Pool | PoolClient, userId: string, endpoint: string) {
  return c.query(
    `insert into push_subscriptions (user_id, endpoint, p256dh, auth) values ($1, $2, 'p', 'a')`,
    [userId, endpoint],
  );
}

beforeAll(async () => {
  db = await setupTestDb();
  userA = await insertUser('a@exemplo.com');
  userB = await insertUser('b@exemplo.com');
  await insertReminder(db.adminPool, userA);
  await insertReminder(db.adminPool, userB);
  await insertSubscription(db.adminPool, userA, 'https://push.exemplo.com/a');
  await insertSubscription(db.adminPool, userB, 'https://push.exemplo.com/b');
});

afterAll(async () => {
  await db.close();
});

describe('isolamento por usuário (RLS)', () => {
  it('usuário A enxerga só os próprios lembretes, nunca os de B', async () => {
    const rows = await withUser(db.appPool, userA, (c) => c.query('select user_id from reminders'));
    expect(rows.rows).toEqual([{ user_id: userA }]);
  });

  it('sem usuário definido a consulta não retorna nada', async () => {
    const r = await db.appPool.query('select * from reminders');
    expect(r.rowCount).toBe(0);
  });

  it('o usuário definido não vaza para a transação seguinte na mesma conexão', async () => {
    const pool = createPool(db.appUrl, { max: 1 });
    try {
      await withUser(pool, userA, (c) => c.query('select 1'));
      const r = await pool.query('select * from reminders');
      expect(r.rowCount).toBe(0);
    } finally {
      await pool.end();
    }
  });

  it('usuário A não consegue inserir lembrete em nome de B', async () => {
    await expect(withUser(db.appPool, userA, (c) => insertReminder(c, userB))).rejects.toThrow();
  });

  it('usuário A não altera nem apaga lembrete de B', async () => {
    const upd = await withUser(db.appPool, userA, (c) =>
      c.query(`update reminders set status = 'cancelled' where user_id = $1`, [userB]),
    );
    const del = await withUser(db.appPool, userA, (c) =>
      c.query('delete from reminders where user_id = $1', [userB]),
    );
    expect(upd.rowCount).toBe(0);
    expect(del.rowCount).toBe(0);
  });

  it('usuário A não enxerga as assinaturas de push de B', async () => {
    const r = await withUser(db.appPool, userA, (c) => c.query('select endpoint from push_subscriptions'));
    expect(r.rows).toEqual([{ endpoint: 'https://push.exemplo.com/a' }]);
  });

  it('withUser recusa um userId que não é UUID', async () => {
    await expect(withUser(db.appPool, "x'; drop table users; --", (c) => c.query('select 1'))).rejects.toThrow();
  });
});

describe('papel do worker', () => {
  it('lê lembretes de todos os usuários', async () => {
    const r = await db.workerPool.query('select * from reminders');
    expect(r.rowCount).toBe(2);
  });

  it('atualiza e insere lembretes, mas não apaga', async () => {
    const upd = await db.workerPool.query(`update reminders set attempts = attempts + 1 where user_id = $1`, [userA]);
    expect(upd.rowCount).toBe(1);
    await expect(insertReminder(db.workerPool, userA)).resolves.toBeTruthy();
    await expect(db.workerPool.query('delete from reminders')).rejects.toThrow(/permission denied/);
  });

  it('apaga assinaturas de push mortas, mas não cria nem altera', async () => {
    await expect(insertSubscription(db.workerPool, userA, 'https://push.exemplo.com/x')).rejects.toThrow();
    const del = await db.workerPool.query(`delete from push_subscriptions where endpoint = 'https://push.exemplo.com/b'`);
    expect(del.rowCount).toBe(1);
  });
});

describe('esquema', () => {
  it('e-mail é único sem diferenciar maiúsculas', async () => {
    await expect(insertUser('A@Exemplo.com')).rejects.toThrow(/unique/);
  });

  it('status do lembrete só aceita os valores previstos', async () => {
    await expect(
      db.adminPool.query(`update reminders set status = 'qualquer' where user_id = $1`, [userA]),
    ).rejects.toThrow(/check/);
  });

  it('a API grava na auditoria mas não a lê', async () => {
    await expect(
      db.appPool.query(`insert into audit_log (event, meta) values ('teste', '{}')`),
    ).resolves.toBeTruthy();
    await expect(db.appPool.query('select * from audit_log')).rejects.toThrow(/permission denied/);
  });
});
