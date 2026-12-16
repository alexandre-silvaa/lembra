import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { encryptField, generateDataKey, wrapKey } from '../crypto/field.js';
import { setupTestDb, type TestDb } from '../db/test-db.js';
import type { PushPayload, PushSender } from '../push/sender.js';
import type { ProcessDeps } from './process-due.js';
import { startWorker } from './loop.js';

const master = Buffer.alloc(32, 7);
let db: TestDb;
let errors: string[];

const sent: PushPayload[] = [];
const sender: PushSender = {
  async send(_sub, payload) {
    sent.push(payload);
    return 'ok';
  },
};

const deps = (extra: Partial<ProcessDeps> = {}): ProcessDeps => ({
  pool: db.workerPool,
  masterKey: master,
  actionSecret: 'segredo-de-teste-com-mais-de-32-caracteres',
  sender,
  now: () => new Date(),
  log: { info: () => undefined, error: (_o, msg) => errors.push(msg) },
  ...extra,
});

async function seedDueReminder(title: string): Promise<void> {
  const key = generateDataKey();
  const u = await db.adminPool.query(
    `insert into users (email, password_hash, data_key_enc, timezone) values ($1, 'h', $2, 'UTC') returning id`,
    [`${title}@exemplo.com`, wrapKey(master, key)],
  );
  const id = u.rows[0].id;
  await db.adminPool.query(
    `insert into push_subscriptions (user_id, endpoint, p256dh, auth) values ($1, $2, 'p', 'a')`,
    [id, `https://fcm.googleapis.com/fcm/send/${title}`],
  );
  await db.adminPool.query(
    `insert into reminders (user_id, title_enc, due_at, timezone, notify_at)
     values ($1, $2, now() - interval '1 minute', 'UTC', now() - interval '1 minute')`,
    [id, encryptField(key, title)],
  );
}

async function waitFor(condition: () => boolean, timeoutMs = 5000): Promise<void> {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > timeoutMs) throw new Error('tempo esgotado esperando a condição');
    await new Promise((r) => setTimeout(r, 10));
  }
}

beforeAll(async () => {
  db = await setupTestDb();
});

afterAll(async () => {
  await db.close();
});

beforeEach(async () => {
  await db.adminPool.query('truncate users cascade');
  sent.length = 0;
  errors = [];
});

describe('startWorker', () => {
  it('processa os lembretes vencidos, inclusive os que aparecem depois, e encerra com o sinal', async () => {
    const controller = new AbortController();
    await seedDueReminder('primeiro');
    const running = startWorker(deps(), { intervalMs: 20, signal: controller.signal });

    await waitFor(() => sent.length === 1);
    await seedDueReminder('segundo');
    await waitFor(() => sent.length === 2);

    controller.abort();
    await running;
    expect(sent.map((p) => p.title).sort()).toEqual(['primeiro', 'segundo']);
  });

  it('encerra na hora quando o sinal dispara durante a espera, mesmo com intervalo longo', async () => {
    const controller = new AbortController();
    const running = startWorker(deps(), { intervalMs: 60_000, signal: controller.signal });
    await new Promise((r) => setTimeout(r, 100));
    const started = Date.now();
    controller.abort();
    await running;
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it('com o sinal já disparado, não processa nada e resolve', async () => {
    await seedDueReminder('nunca');
    const controller = new AbortController();
    controller.abort();
    await startWorker(deps(), { intervalMs: 20, signal: controller.signal });
    expect(sent).toHaveLength(0);
  });

  it('uma falha do banco é registrada, não derruba o laço, e o processamento volta quando o banco volta', async () => {
    let healthy = false;
    const flaky = {
      connect: (...args: unknown[]) =>
        healthy ? (db.workerPool.connect as (...a: unknown[]) => unknown)(...args) : Promise.reject(new Error('banco fora do ar')),
    } as unknown as Pool;
    const controller = new AbortController();
    await seedDueReminder('resiliente');
    const running = startWorker(deps({ pool: flaky }), { intervalMs: 20, signal: controller.signal });

    await waitFor(() => errors.length >= 2);
    expect(sent).toHaveLength(0);
    healthy = true;
    await waitFor(() => sent.length === 1);

    controller.abort();
    await running;
  });
});
