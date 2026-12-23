import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { decryptField, encryptField, generateDataKey, wrapKey } from '../crypto/field.js';
import { setupTestDb, type TestDb } from '../db/test-db.js';
import type { PushPayload, PushResult, PushSender } from '../push/sender.js';
import type { Recurrence } from '../reminders/recurrence.js';
import { verifyActionToken } from '../reminders/action-token.js';
import { processDueReminders, type ProcessDeps } from './process-due.js';

const master = Buffer.alloc(32, 7);
const ACTION_SECRET = 'segredo-de-teste-com-mais-de-32-caracteres';
const TZ = 'America/Sao_Paulo';
const T0 = new Date('2026-12-14T15:00:00Z'); // 12:00 em São Paulo
const sec = (n: number) => new Date(T0.getTime() + n * 1000);

let db: TestDb;
let clock: Date;
let logs: string[];

type SentCall = { sub: { endpoint: string; p256dh: string; auth: string }; payload: PushPayload };

class FakeSender implements PushSender {
  calls: SentCall[] = [];
  constructor(
    private readonly outcome: (callNumber: number, sub: SentCall['sub']) => PushResult | Error = () => 'ok',
    private readonly delayMs = 0,
  ) {}
  async send(sub: SentCall['sub'], payload: PushPayload): Promise<PushResult> {
    this.calls.push({ sub, payload });
    if (this.delayMs) await new Promise((r) => setTimeout(r, this.delayMs));
    const result = this.outcome(this.calls.length, sub);
    if (result instanceof Error) throw result;
    return result;
  }
}

const deps = (sender: PushSender, extra: Partial<ProcessDeps> = {}): ProcessDeps => ({
  pool: db.workerPool,
  masterKey: master,
  actionSecret: ACTION_SECRET,
  sender,
  now: () => clock,
  log: {
    info: (obj, msg) => logs.push(JSON.stringify({ obj, msg })),
    error: (obj, msg) => logs.push(JSON.stringify({ obj, msg })),
  },
  ...extra,
});

type User = { id: string; key: Buffer };

async function seedUser(email = 'ana@exemplo.com'): Promise<User> {
  const key = generateDataKey();
  const r = await db.adminPool.query(
    `insert into users (email, password_hash, data_key_enc, timezone) values ($1, 'hash', $2, $3) returning id`,
    [email, wrapKey(master, key), TZ],
  );
  return { id: r.rows[0].id, key };
}

type ReminderSeed = {
  title?: string;
  note?: string;
  dueAt?: Date;
  notifyAt?: Date;
  timezone?: string;
  recurrence?: Recurrence;
  status?: string;
  attempts?: number;
  titleEnc?: Buffer;
  seriesId?: string;
};

async function seedReminder(u: User, o: ReminderSeed = {}): Promise<string> {
  const due = o.dueAt ?? sec(-60);
  const r = await db.adminPool.query(
    `insert into reminders (user_id, title_enc, note_enc, due_at, timezone, recurrence, status, notify_at, attempts, series_id)
     values ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, coalesce($10::uuid, gen_random_uuid())) returning id`,
    [
      u.id,
      o.titleEnc ?? encryptField(u.key, o.title ?? 'Dentista 🦷'),
      o.note ? encryptField(u.key, o.note) : null,
      due,
      o.timezone ?? TZ,
      o.recurrence ? JSON.stringify(o.recurrence) : null,
      o.status ?? 'pending',
      o.notifyAt ?? due,
      o.attempts ?? 0,
      o.seriesId ?? null,
    ],
  );
  return r.rows[0].id;
}

async function seedSub(u: User, n: number | string = 1): Promise<string> {
  const endpoint = `https://fcm.googleapis.com/fcm/send/dispositivo-${n}`;
  await db.adminPool.query(
    `insert into push_subscriptions (user_id, endpoint, p256dh, auth) values ($1, $2, $3, $4)`,
    [u.id, endpoint, `p256dh-${n}`, `auth-${n}`],
  );
  return endpoint;
}

const row = async (id: string) =>
  (await db.adminPool.query('select * from reminders where id = $1', [id])).rows[0];
const count = async (where = 'true') =>
  (await db.adminPool.query(`select count(*)::int as n from reminders where ${where}`)).rows[0].n as number;

beforeAll(async () => {
  db = await setupTestDb();
});

afterAll(async () => {
  await db.close();
});

beforeEach(async () => {
  await db.adminPool.query('truncate users cascade');
  clock = new Date(T0);
  logs = [];
});

describe('envio', () => {
  it('envia um lembrete vencido uma vez e marca como sent', async () => {
    const u = await seedUser();
    await seedSub(u);
    const id = await seedReminder(u, { title: 'Dentista 🦷', note: 'Levar o exame' });
    const sender = new FakeSender();

    const result = await processDueReminders(deps(sender));

    expect(result).toEqual({ sent: 1, retried: 0, failed: 0 });
    expect(sender.calls).toHaveLength(1);
    const { actionToken, ...rest } = sender.calls[0]!.payload;
    // o token carrega o usuário e o lembrete certos, assinado com o segredo de ações
    expect(verifyActionToken(ACTION_SECRET, actionToken, clock)).toEqual({ userId: u.id, reminderId: id });
    expect(rest).toEqual({
      reminderId: id,
      tag: id,
      title: 'Dentista 🦷',
      body: 'Agora, às 12:00',
      actions: [
        { action: 'snooze', title: 'Adiar 10 min' },
        { action: 'complete', title: 'Concluir' },
      ],
    });
    expect(sender.calls[0]!.sub).toEqual({
      endpoint: 'https://fcm.googleapis.com/fcm/send/dispositivo-1',
      p256dh: 'p256dh-1',
      auth: 'auth-1',
    });
    const r = await row(id);
    expect(r.status).toBe('sent');
    expect(r.sent_at.toISOString()).toBe(T0.toISOString());

    expect(await processDueReminders(deps(sender))).toEqual({ sent: 0, retried: 0, failed: 0 });
    expect(sender.calls).toHaveLength(1);
  });

  it('o horário do corpo usa o fuso do lembrete, na hora do envio', async () => {
    const u = await seedUser();
    await seedSub(u);
    await seedReminder(u, { timezone: 'Asia/Tokyo' });
    const sender = new FakeSender();
    await processDueReminders(deps(sender));
    expect(sender.calls[0]!.payload.body).toBe('Agora, às 00:00'); // 15:00 UTC = 00:00 em Tóquio
  });

  it('dois processadores simultâneos enviam exatamente uma vez', async () => {
    const u = await seedUser();
    await seedSub(u);
    await seedReminder(u);
    const sender = new FakeSender(() => 'ok', 150);

    const results = await Promise.all([processDueReminders(deps(sender)), processDueReminders(deps(sender))]);

    expect(sender.calls).toHaveLength(1);
    expect(results.reduce((sum, r) => sum + r.sent, 0)).toBe(1);
  });

  it('muitos lembretes e dois processadores: cada um é enviado exatamente uma vez', async () => {
    const u = await seedUser();
    await seedSub(u);
    for (let i = 0; i < 12; i++) await seedReminder(u, { title: `item ${i}`, dueAt: sec(-100 - i) });
    const sender = new FakeSender(() => 'ok', 10);

    await Promise.all([processDueReminders(deps(sender)), processDueReminders(deps(sender))]);

    const ids = sender.calls.map((c) => c.payload.reminderId);
    expect(ids).toHaveLength(12);
    expect(new Set(ids).size).toBe(12);
    expect(await count(`status = 'sent'`)).toBe(12);
  });

  it('lembrete atrasado em 2 horas é enviado uma vez, sem pular nem repetir', async () => {
    const u = await seedUser();
    await seedSub(u);
    const id = await seedReminder(u, { dueAt: sec(-2 * 3600) });
    const sender = new FakeSender();
    await processDueReminders(deps(sender));
    await processDueReminders(deps(sender));
    expect(sender.calls).toHaveLength(1);
    expect((await row(id)).status).toBe('sent');
  });

  it('lembrete ainda não vencido não é enviado', async () => {
    const u = await seedUser();
    await seedSub(u);
    const id = await seedReminder(u, { dueAt: sec(60) });
    const sender = new FakeSender();
    expect(await processDueReminders(deps(sender))).toEqual({ sent: 0, retried: 0, failed: 0 });
    expect(sender.calls).toHaveLength(0);
    expect((await row(id)).status).toBe('pending');
  });

  it('só processa pending: sent, done, failed e cancelled são ignorados', async () => {
    const u = await seedUser();
    await seedSub(u);
    for (const status of ['sent', 'done', 'failed', 'cancelled']) await seedReminder(u, { status });
    const sender = new FakeSender();
    await processDueReminders(deps(sender));
    expect(sender.calls).toHaveLength(0);
  });

  it('respeita o batchSize e deixa o resto para o próximo ciclo', async () => {
    const u = await seedUser();
    await seedSub(u);
    for (let i = 0; i < 5; i++) await seedReminder(u, { dueAt: sec(-100 - i) });
    const sender = new FakeSender();
    expect(await processDueReminders(deps(sender, { batchSize: 2 }))).toEqual({ sent: 2, retried: 0, failed: 0 });
    expect(await count(`status = 'pending'`)).toBe(3);
  });

  it('envia só para as assinaturas do dono do lembrete', async () => {
    const ana = await seedUser('ana@exemplo.com');
    const bia = await seedUser('bia@exemplo.com');
    const anaSub = await seedSub(ana, 'ana');
    await seedSub(bia, 'bia');
    await seedReminder(ana);
    const sender = new FakeSender();
    await processDueReminders(deps(sender));
    expect(sender.calls.map((c) => c.sub.endpoint)).toEqual([anaSub]);
  });

  it('envia a todas as assinaturas do usuário', async () => {
    const u = await seedUser();
    await seedSub(u, 1);
    await seedSub(u, 2);
    await seedReminder(u);
    const sender = new FakeSender();
    await processDueReminders(deps(sender));
    expect(sender.calls).toHaveLength(2);
  });
});

describe('nova tentativa com recuo exponencial', () => {
  it('retry: attempts sobe e notify_at recua 30 s, depois 60 s', async () => {
    const u = await seedUser();
    await seedSub(u);
    const id = await seedReminder(u);
    const sender = new FakeSender(() => 'retry');

    expect(await processDueReminders(deps(sender))).toEqual({ sent: 0, retried: 1, failed: 0 });
    let r = await row(id);
    expect([r.status, r.attempts, r.notify_at.toISOString()]).toEqual(['pending', 1, sec(30).toISOString()]);

    await processDueReminders(deps(sender)); // ainda não é hora
    expect(sender.calls).toHaveLength(1);

    clock = sec(30);
    await processDueReminders(deps(sender));
    r = await row(id);
    expect([r.attempts, r.notify_at.toISOString()]).toEqual([2, sec(30 + 60).toISOString()]);
  });

  it('o recuo é limitado a 1 hora', async () => {
    const u = await seedUser();
    await seedSub(u);
    const id = await seedReminder(u, { attempts: 9 });
    await processDueReminders(deps(new FakeSender(() => 'retry'), { maxAttempts: 20 }));
    expect((await row(id)).notify_at.toISOString()).toBe(sec(3600).toISOString());
  });

  it('após 6 falhas vira failed com failure_reason delivery_failed', async () => {
    const u = await seedUser();
    await seedSub(u);
    const id = await seedReminder(u);
    const sender = new FakeSender(() => 'retry');
    const totals = { sent: 0, retried: 0, failed: 0 };
    for (let i = 0; i < 8; i++) {
      const r = await processDueReminders(deps(sender));
      totals.sent += r.sent;
      totals.retried += r.retried;
      totals.failed += r.failed;
      clock = new Date(clock.getTime() + 2 * 3600_000);
    }
    expect(sender.calls).toHaveLength(6);
    expect(totals).toEqual({ sent: 0, retried: 5, failed: 1 });
    const r = await row(id);
    expect([r.status, r.failure_reason, r.attempts]).toEqual(['failed', 'delivery_failed', 6]);
  });

  it('um lembrete com attempts já no limite não é processado', async () => {
    const u = await seedUser();
    await seedSub(u);
    await seedReminder(u, { attempts: 6 });
    const sender = new FakeSender();
    await processDueReminders(deps(sender));
    expect(sender.calls).toHaveLength(0);
  });

  it('se o sender lança exceção, o lembrete não fica preso nem é duplicado, e os outros seguem', async () => {
    const u = await seedUser();
    await seedSub(u);
    const first = await seedReminder(u, { title: 'primeiro', dueAt: sec(-200) });
    const second = await seedReminder(u, { title: 'segundo', dueAt: sec(-100) });
    const sender = new FakeSender((n) => (n === 1 ? new Error('rede caiu') : 'ok'));

    const result = await processDueReminders(deps(sender));

    expect(result).toEqual({ sent: 1, retried: 1, failed: 0 });
    expect(sender.calls).toHaveLength(2);
    const a = await row(first);
    expect([a.status, a.attempts, a.notify_at.toISOString()]).toEqual(['pending', 1, sec(30).toISOString()]);
    expect((await row(second)).status).toBe('sent');
  });
});

describe('assinaturas mortas e ausentes', () => {
  it('gone apaga a assinatura e, sem outras, marca failed/no_subscription', async () => {
    const u = await seedUser();
    await seedSub(u);
    const id = await seedReminder(u);
    const result = await processDueReminders(deps(new FakeSender(() => 'gone')));
    expect(result).toEqual({ sent: 0, retried: 0, failed: 1 });
    const r = await row(id);
    expect([r.status, r.failure_reason]).toEqual(['failed', 'no_subscription']);
    expect(await db.adminPool.query('select 1 from push_subscriptions')).toHaveProperty('rowCount', 0);
  });

  it('com duas assinaturas, a morta é apagada e a outra recebe: sent', async () => {
    const u = await seedUser();
    const dead = await seedSub(u, 1);
    const alive = await seedSub(u, 2);
    const id = await seedReminder(u);
    const sender = new FakeSender((_n, sub) => (sub.endpoint === dead ? 'gone' : 'ok'));
    expect(await processDueReminders(deps(sender))).toEqual({ sent: 1, retried: 0, failed: 0 });
    expect((await row(id)).status).toBe('sent');
    const left = await db.adminPool.query('select endpoint from push_subscriptions');
    expect(left.rows).toEqual([{ endpoint: alive }]);
  });

  it('ao menos um ok basta: uma assinatura com retry não impede o sent', async () => {
    const u = await seedUser();
    await seedSub(u, 1);
    await seedSub(u, 2);
    const id = await seedReminder(u);
    const sender = new FakeSender((n) => (n === 1 ? 'retry' : 'ok'));
    expect(await processDueReminders(deps(sender))).toEqual({ sent: 1, retried: 0, failed: 0 });
    expect((await row(id)).status).toBe('sent');
  });

  it('usuário sem assinaturas: failed/no_subscription e o sender nem é chamado', async () => {
    const u = await seedUser();
    const id = await seedReminder(u);
    const sender = new FakeSender();
    expect(await processDueReminders(deps(sender))).toEqual({ sent: 0, retried: 0, failed: 1 });
    expect(sender.calls).toHaveLength(0);
    const r = await row(id);
    expect([r.status, r.failure_reason]).toEqual(['failed', 'no_subscription']);
  });
});

describe('recorrência', () => {
  const daily: Recurrence = { freq: 'daily', anchorTime: '11:59' };

  it('cria a próxima ocorrência na mesma transação, sem duplicar se reprocessado', async () => {
    const u = await seedUser();
    await seedSub(u);
    const id = await seedReminder(u, { title: 'Remédio', note: 'Com água', recurrence: daily });
    const sender = new FakeSender();

    await processDueReminders(deps(sender));
    await processDueReminders(deps(sender));

    expect(sender.calls).toHaveLength(1);
    expect(await count()).toBe(2);
    const original = await row(id);
    const next = (await db.adminPool.query(`select * from reminders where status = 'pending'`)).rows[0];
    expect(next.series_id).toBe(original.series_id);
    expect(next.due_at.toISOString()).toBe(new Date(original.due_at.getTime() + 24 * 3600_000).toISOString());
    expect(next.notify_at.toISOString()).toBe(next.due_at.toISOString());
    expect(next.recurrence).toEqual(daily);
    expect(next.attempts).toBe(0);
    expect(decryptField(u.key, next.title_enc)).toBe('Remédio');
    expect(decryptField(u.key, next.note_enc)).toBe('Com água');
  });

  it('uma falha final também mantém a série viva (próxima ocorrência criada)', async () => {
    const u = await seedUser(); // sem assinaturas
    const id = await seedReminder(u, { recurrence: daily });
    await processDueReminders(deps(new FakeSender()));
    expect((await row(id)).status).toBe('failed');
    expect(await count(`status = 'pending'`)).toBe(1);
  });

  it('série esquecida há 3 dias: a próxima ocorrência é a primeira depois de agora', async () => {
    const u = await seedUser();
    await seedSub(u);
    await seedReminder(u, { dueAt: sec(-3 * 86400), recurrence: daily });
    await processDueReminders(deps(new FakeSender()));
    const next = (await db.adminPool.query(`select due_at from reminders where status = 'pending'`)).rows[0];
    const ahead = next.due_at.getTime() - T0.getTime();
    expect(ahead).toBeGreaterThan(0);
    expect(ahead).toBeLessThanOrEqual(24 * 3600_000);
  });

  it('não cria outra ocorrência se a série já tem uma pendente', async () => {
    const u = await seedUser();
    await seedSub(u);
    const id = await seedReminder(u, { recurrence: daily });
    const { series_id } = await row(id);
    await seedReminder(u, { dueAt: sec(86400), recurrence: daily, seriesId: series_id });
    await processDueReminders(deps(new FakeSender()));
    expect(await count()).toBe(2);
  });

  it('lembrete simples não cria nada novo', async () => {
    const u = await seedUser();
    await seedSub(u);
    await seedReminder(u);
    await processDueReminders(deps(new FakeSender()));
    expect(await count()).toBe(1);
  });
});

describe('repetição por intervalo', () => {
  const every6h: Recurrence = { freq: 'interval', everyMinutes: 360 };
  const HOUR = 3600;
  const SERIES = '11111111-1111-4111-8111-111111111111';
  const seed = (u: User, o: ReminderSeed) => seedReminder(u, { recurrence: every6h, seriesId: SERIES, ...o });
  const pending = async () =>
    (await db.adminPool.query("select id, due_at from reminders where status = 'pending' order by due_at")).rows as {
      id: string;
      due_at: Date;
    }[];

  it('enviar o aviso novo cancela o anterior não concluído e agenda o próximo', async () => {
    const u = await seedUser();
    await seedSub(u);
    const previous = await seed(u, { status: 'sent', dueAt: sec(-6 * HOUR) });
    const current = await seed(u, { dueAt: T0 });
    await processDueReminders(deps(new FakeSender()));
    expect((await row(previous)).status).toBe('cancelled');
    expect((await row(current)).status).toBe('sent');
    expect((await pending()).map((r) => r.due_at)).toEqual([sec(6 * HOUR)]);
  });

  it('o anterior já concluído continua concluído', async () => {
    const u = await seedUser();
    await seedSub(u);
    const previous = await seed(u, { status: 'done', dueAt: sec(-6 * HOUR) });
    await seed(u, { dueAt: T0 });
    await processDueReminders(deps(new FakeSender()));
    expect((await row(previous)).status).toBe('done');
  });

  it('anterior adiado para depois do novo também é substituído, e a série continua', async () => {
    const u = await seedUser();
    await seedSub(u);
    const snoozed = await seed(u, { dueAt: sec(-6 * HOUR), notifyAt: sec(HOUR) });
    await seed(u, { dueAt: T0 });
    await processDueReminders(deps(new FakeSender()));
    expect((await row(snoozed)).status).toBe('cancelled');
    expect((await pending()).map((r) => r.due_at)).toEqual([sec(6 * HOUR)]);
  });

  it('adiado que dispara antes do próximo não cria segunda pendente nem cancela a próxima', async () => {
    const u = await seedUser();
    await seedSub(u);
    const snoozed = await seed(u, { dueAt: sec(-HOUR), notifyAt: T0 });
    const next = await seed(u, { dueAt: sec(5 * HOUR) });
    await processDueReminders(deps(new FakeSender()));
    expect((await row(snoozed)).status).toBe('sent');
    expect((await pending()).map((r) => r.id)).toEqual([next]);
  });

  it('falha de entrega com nova tentativa não cancela o anterior', async () => {
    const u = await seedUser();
    await seedSub(u);
    const previous = await seed(u, { status: 'sent', dueAt: sec(-6 * HOUR) });
    await seed(u, { dueAt: T0 });
    expect(await processDueReminders(deps(new FakeSender(() => 'retry')))).toMatchObject({ retried: 1 });
    expect((await row(previous)).status).toBe('sent');
  });

  it.each([
    ['sem aparelho inscrito', false],
    ['na última tentativa de entrega', true],
  ])('falha %s: um anterior adiado para amanhã não cala a série nem é descartado', async (_name, subscribed) => {
    const u = await seedUser();
    if (subscribed) await seedSub(u);
    const snoozed = await seed(u, { dueAt: sec(-6 * HOUR), notifyAt: sec(21 * HOUR) });
    const current = await seed(u, { dueAt: T0, attempts: 5 });
    await processDueReminders(deps(new FakeSender(() => 'retry')));
    expect((await row(current)).status).toBe('failed');
    expect((await pending()).map((r) => r.due_at)).toEqual([sec(-6 * HOUR), sec(6 * HOUR)]);
    expect((await row(snoozed)).notify_at).toEqual(sec(21 * HOUR));
  });

  it('adiado que dispara depois de a próxima ser concluída antes da hora não a cria de novo', async () => {
    const u = await seedUser();
    await seedSub(u);
    await seed(u, { dueAt: sec(-5 * HOUR), notifyAt: T0 });
    await seed(u, { status: 'done', dueAt: sec(HOUR) });
    await processDueReminders(deps(new FakeSender()));
    expect((await pending()).map((r) => r.due_at)).toEqual([sec(7 * HOUR)]);
  });

  it('não toca em outra série', async () => {
    const u = await seedUser();
    await seedSub(u);
    const other = await seedReminder(u, { recurrence: every6h, status: 'sent', dueAt: sec(-6 * HOUR) });
    await seed(u, { dueAt: T0 });
    await processDueReminders(deps(new FakeSender()));
    expect((await row(other)).status).toBe('sent');
  });

  it('diária não cancela a anterior', async () => {
    const u = await seedUser();
    await seedSub(u);
    const previous = await seed(u, { recurrence: { freq: 'daily' }, status: 'sent', dueAt: sec(-24 * HOUR) });
    await seed(u, { recurrence: { freq: 'daily' }, dueAt: T0 });
    await processDueReminders(deps(new FakeSender()));
    expect((await row(previous)).status).toBe('sent');
  });

  it('último aviso: envia e não cria próxima', async () => {
    const u = await seedUser();
    await seedSub(u);
    const last = await seed(u, { recurrence: { ...every6h, until: sec(6 * HOUR).toISOString() }, dueAt: T0 });
    await processDueReminders(deps(new FakeSender()));
    expect((await row(last)).status).toBe('sent');
    expect(await pending()).toEqual([]);
  });

  it('parado por 2 dias: um envio só e a próxima no horário original', async () => {
    const u = await seedUser();
    await seedSub(u);
    await seed(u, { dueAt: sec(-49 * HOUR) });
    const sender = new FakeSender();
    await processDueReminders(deps(sender));
    expect(sender.calls).toHaveLength(1);
    expect((await pending()).map((r) => r.due_at)).toEqual([sec(5 * HOUR)]);
  });

  it('a tag da notificação é a série no intervalo e o lembrete nas demais', async () => {
    const u = await seedUser();
    await seedSub(u);
    await seed(u, { dueAt: sec(-10) });
    const daily = await seedReminder(u, { recurrence: { freq: 'daily' }, dueAt: sec(-5) });
    const sender = new FakeSender();
    await processDueReminders(deps(sender));
    expect(sender.calls.map((c) => c.payload.tag)).toEqual([SERIES, daily]);
  });
});

describe('lembretes envenenados não travam a fila', () => {
  it('título que não decifra vira failed/decrypt_failed e os outros são enviados', async () => {
    const u = await seedUser();
    await seedSub(u);
    const bad = await seedReminder(u, { titleEnc: Buffer.from('isto-nao-e-um-blob-cifrado-valido-de-jeito-nenhum'), dueAt: sec(-500) });
    const good = await seedReminder(u, { title: 'bom', dueAt: sec(-100) });
    const sender = new FakeSender();

    expect(await processDueReminders(deps(sender))).toEqual({ sent: 1, retried: 0, failed: 1 });

    const r = await row(bad);
    expect([r.status, r.failure_reason]).toEqual(['failed', 'decrypt_failed']);
    expect((await row(good)).status).toBe('sent');
    expect(sender.calls).toHaveLength(1);
  });

  it('agenda inválida (fuso inexistente) falha antes de enviar, sem duplicar nem travar', async () => {
    const u = await seedUser();
    await seedSub(u);
    const bad = await seedReminder(u, { timezone: 'Marte/Olimpo', recurrence: { freq: 'daily' }, dueAt: sec(-500) });
    const good = await seedReminder(u, { dueAt: sec(-100) });
    const sender = new FakeSender();

    const result = await processDueReminders(deps(sender));

    expect(result).toEqual({ sent: 1, retried: 0, failed: 1 });
    const r = await row(bad);
    expect([r.status, r.failure_reason]).toEqual(['failed', 'invalid_schedule']);
    expect(sender.calls.map((c) => c.payload.reminderId)).toEqual([good]);
  });

  it('erro inesperado do banco num lembrete desfaz só ele, não é reenviado no mesmo ciclo e os outros seguem', async () => {
    const u = await seedUser();
    await seedSub(u);
    // A restrição abaixo faz o INSERT da próxima ocorrência (due_at no dia 15) falhar depois do envio.
    const broken = await seedReminder(u, { dueAt: sec(-500) });
    await db.adminPool.query(`update reminders set recurrence = '{"freq":"daily","anchorTime":"11:59"}'::jsonb where id = $1`, [broken]);
    await db.adminPool.query(`alter table reminders add constraint teste_sem_serie check (status <> 'pending' or due_at < timestamptz '2026-12-15 00:00:00+00')`);
    try {
      const good = await seedReminder(u, { dueAt: sec(-100) });
      const sender = new FakeSender();
      const result = await processDueReminders(deps(sender));

      expect(sender.calls.map((c) => c.payload.reminderId)).toEqual([broken, good]);
      expect(result.sent).toBe(1);
      expect((await row(broken)).status).toBe('pending'); // transação desfeita: volta no próximo ciclo
      expect((await row(good)).status).toBe('sent');
    } finally {
      await db.adminPool.query('alter table reminders drop constraint teste_sem_serie');
    }
  });
});

describe('falha de banco depois do envio', () => {
  it('conta a tentativa, recua e acaba em failed: nunca reenvia a cada ciclo para sempre', async () => {
    const u = await seedUser();
    await seedSub(u);
    const broken = await seedReminder(u, { dueAt: sec(-500) });
    await db.adminPool.query(`update reminders set recurrence = '{"freq":"daily","anchorTime":"11:59"}'::jsonb where id = $1`, [broken]);
    await db.adminPool.query(`alter table reminders add constraint teste_sem_serie check (status <> 'pending' or due_at < timestamptz '2026-12-15 00:00:00+00')`);
    try {
      const sender = new FakeSender();
      await processDueReminders(deps(sender));
      const first = await row(broken);
      expect(first.attempts).toBe(1);
      expect(first.status).toBe('pending');
      expect(first.notify_at.getTime()).toBeGreaterThan(clock.getTime()); // recuo

      // Um segundo ciclo logo em seguida não reenvia.
      await processDueReminders(deps(sender));
      expect(sender.calls).toHaveLength(1);

      // Com o tempo passando, as tentativas se esgotam em vez de reenviar para sempre.
      for (let i = 0; i < 10; i++) {
        clock = new Date(clock.getTime() + 2 * 3_600_000);
        await processDueReminders(deps(sender));
      }
      const last = await row(broken);
      expect([last.status, last.failure_reason]).toEqual(['failed', 'post_send_error']);
      expect(sender.calls).toHaveLength(6);
    } finally {
      await db.adminPool.query('alter table reminders drop constraint teste_sem_serie');
    }
  });
});

describe('log', () => {
  it('o título decifrado vai no payload e não aparece em nenhum log', async () => {
    const u = await seedUser();
    const endpoint = await seedSub(u);
    await seedReminder(u, { title: 'Titulo-Sigiloso-123', note: 'Nota-Sigilosa-456', dueAt: sec(-300) });
    await seedReminder(u, { title: 'Outro-Sigiloso-789', dueAt: sec(-200) });
    await seedReminder(u, { title: 'Terceiro-Sigiloso-000', dueAt: sec(-100) });
    const sender = new FakeSender((n) => (n === 1 ? 'retry' : n === 2 ? new Error('falhou: https://fcm.googleapis.com/x') : 'ok'));

    await processDueReminders(deps(sender));

    expect(sender.calls[0]!.payload.title).toBe('Titulo-Sigiloso-123');
    const output = logs.join('\n');
    expect(logs.length).toBeGreaterThan(0);
    for (const secret of ['Sigiloso', 'Sigilosa', endpoint, 'p256dh-1', 'auth-1', 'falhou']) {
      expect(output).not.toContain(secret);
    }
  });
});
