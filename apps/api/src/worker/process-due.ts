import { DateTime } from 'luxon';
import type { Pool, PoolClient } from 'pg';
import { decryptField, unwrapKey } from '../crypto/field.js';
import { withTx } from '../db/pool.js';
import type { PushPayload, PushResult, PushSender } from '../push/sender.js';
import { signActionToken } from '../reminders/action-token.js';
import { nextOccurrenceAfter, type Recurrence } from '../reminders/recurrence.js';
import { continueSeries, resumeAfter, supersedePrevious } from '../reminders/series.js';

export const DEFAULT_BATCH_SIZE = 50;
export const DEFAULT_MAX_ATTEMPTS = 6;
const BACKOFF_BASE_MS = 30_000;
const BACKOFF_CAP_MS = 3_600_000;

/** Só ids, contagens e motivos: título, nota, endpoint e chaves nunca entram no log. */
export type WorkerLogger = {
  info(obj: Record<string, unknown>, msg: string): void;
  error(obj: Record<string, unknown>, msg: string): void;
};

export type ProcessDeps = {
  pool: Pool;
  masterKey: Buffer;
  /** Segredo de onde sai a chave dos tokens de ação (o mesmo JWT_SECRET da API). */
  actionSecret: string;
  sender: PushSender;
  now: () => Date;
  batchSize?: number;
  maxAttempts?: number;
  log?: WorkerLogger;
};

export type ProcessResult = { sent: number; retried: number; failed: number };

type Outcome = keyof ProcessResult;

type DueRow = {
  id: string;
  user_id: string;
  series_id: string;
  title_enc: Buffer;
  note_enc: Buffer | null;
  due_at: Date;
  timezone: string;
  recurrence: Recurrence | null;
  attempts: number;
};

type SubscriptionRow = { id: string; endpoint: string; p256dh: string; auth: string };

/** Erro inesperado ao processar um lembrete: a transação dele foi desfeita e o id fica de fora do ciclo. */
class ReminderError extends Error {
  constructor(
    readonly reminderId: string,
    cause: unknown,
    /** Algum aparelho já tinha recebido o push quando o erro aconteceu (a transação foi desfeita). */
    readonly afterSend = false,
  ) {
    super('Falha ao processar lembrete.', { cause });
  }
}

/**
 * Envia os lembretes vencidos. Cada lembrete é uma transação própria: a linha fica travada com
 * `FOR UPDATE SKIP LOCKED` do envio até o COMMIT, então dois processadores nunca pegam o mesmo.
 */
export async function processDueReminders(deps: ProcessDeps): Promise<ProcessResult> {
  const batchSize = deps.batchSize ?? DEFAULT_BATCH_SIZE;
  const maxAttempts = deps.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
  const totals: ProcessResult = { sent: 0, retried: 0, failed: 0 };
  const skip: string[] = [];

  for (let i = 0; i < batchSize; i++) {
    let outcome: Outcome | null;
    try {
      outcome = await processOne(deps, maxAttempts, skip);
    } catch (err) {
      if (!(err instanceof ReminderError)) throw err;
      skip.push(err.reminderId);
      if (err.afterSend) await countPostSendFailure(deps, err.reminderId, maxAttempts);
      deps.log?.error(
        { reminderId: err.reminderId, reason: err.cause instanceof Error ? err.cause.name : 'desconhecido' },
        'falha ao processar o lembrete; ele volta no próximo ciclo',
      );
      continue;
    }
    if (outcome === null) break;
    totals[outcome]++;
  }
  return totals;
}

/**
 * O envio já aconteceu mas o banco recusou o resultado, e a transação foi desfeita. Sem isso o lembrete
 * voltaria a cada ciclo e seria reenviado sem parar: conta a tentativa (com recuo) e, esgotadas, falha.
 */
async function countPostSendFailure(deps: ProcessDeps, id: string, maxAttempts: number): Promise<void> {
  try {
    await deps.pool.query(
      `update reminders set
         attempts = attempts + 1,
         status = case when attempts + 1 >= $2 then 'failed' else status end,
         failure_reason = case when attempts + 1 >= $2 then 'post_send_error' else failure_reason end,
         notify_at = $3::timestamptz + least(make_interval(secs => $4 * power(2, attempts)), make_interval(secs => $5)),
         updated_at = $3
       where id = $1 and status = 'pending'`,
      [id, maxAttempts, deps.now(), BACKOFF_BASE_MS / 1000, BACKOFF_CAP_MS / 1000],
    );
  } catch (err) {
    deps.log?.error({ reminderId: id, reason: err instanceof Error ? err.name : 'desconhecido' }, 'não foi possível contar a falha pós-envio');
  }
}

async function processOne(deps: ProcessDeps, maxAttempts: number, skip: string[]): Promise<Outcome | null> {
  const now = deps.now();
  let delivered = false;
  const tracked: ProcessDeps = {
    ...deps,
    sender: {
      send: async (sub, payload) => {
        const result = await deps.sender.send(sub, payload);
        if (result === 'ok') delivered = true;
        return result;
      },
    },
  };
  return withTx(deps.pool, async (client) => {
    const found = await client.query<DueRow>(
      `select id, user_id, series_id, title_enc, note_enc, due_at, timezone, recurrence, attempts
       from reminders
       where status = 'pending' and notify_at <= $1 and attempts < $2 and id <> all($3::uuid[])
       order by notify_at, id
       limit 1
       for update skip locked`,
      [now, maxAttempts, skip],
    );
    const row = found.rows[0];
    if (!row) return null;
    try {
      const outcome = await deliver(client, tracked, maxAttempts, row, now);
      deps.log?.info({ reminderId: row.id, outcome }, 'lembrete processado');
      return outcome;
    } catch (err) {
      throw new ReminderError(row.id, err, delivered);
    }
  });
}

type FailReason = 'decrypt_failed' | 'invalid_schedule' | 'no_subscription' | 'delivery_failed';

async function deliver(
  client: PoolClient,
  deps: ProcessDeps,
  maxAttempts: number,
  row: DueRow,
  now: Date,
): Promise<Outcome> {
  const fail = async (reason: FailReason, next: Date | null, attempts = row.attempts): Promise<Outcome> => {
    await client.query(
      `update reminders set status = 'failed', failure_reason = $2, attempts = $3, updated_at = $4 where id = $1`,
      [row.id, reason, attempts, now],
    );
    if (next && row.recurrence) await continueSeries(client, row, next);
    return 'failed';
  };

  // Tudo o que pode dar errado de forma permanente é verificado ANTES de enviar: uma exceção
  // depois do envio desfaria a transação e o lembrete seria enviado de novo a cada ciclo.
  let title: string;
  try {
    const owner = await client.query<{ data_key_enc: Buffer }>('select data_key_enc from users where id = $1', [row.user_id]);
    const dataKey = unwrapKey(deps.masterKey, owner.rows[0]!.data_key_enc);
    title = decryptField(dataKey, row.title_enc);
  } catch {
    return fail('decrypt_failed', null); // não perpetua uma série ilegível
  }

  const after = row.recurrence ? await resumeAfter(client, row, now) : now;
  let body: string;
  let next: Date | null;
  try {
    const local = DateTime.fromJSDate(now, { zone: row.timezone });
    if (!local.isValid) throw new Error('fuso inválido');
    body = `Agora, às ${local.toFormat('HH:mm')}`;
    next = row.recurrence ? nextOccurrenceAfter(row.due_at, row.timezone, row.recurrence, after) : null;
  } catch {
    return fail('invalid_schedule', null);
  }

  const subs = await client.query<SubscriptionRow>(
    'select id, endpoint, p256dh, auth from push_subscriptions where user_id = $1 order by created_at, id',
    [row.user_id],
  );
  if (subs.rows.length === 0) return fail('no_subscription', next);

  const payload: PushPayload = {
    reminderId: row.id,
    tag: row.recurrence?.freq === 'interval' ? row.series_id : row.id,
    title,
    body,
    actionToken: signActionToken(deps.actionSecret, { userId: row.user_id, reminderId: row.id }, now),
    actions: [
      { action: 'snooze', title: 'Adiar 10 min' },
      { action: 'complete', title: 'Concluir' },
    ],
  };

  let anyOk = false;
  let alive = subs.rows.length;
  for (const sub of subs.rows) {
    let result: PushResult;
    try {
      result = await deps.sender.send({ endpoint: sub.endpoint, p256dh: sub.p256dh, auth: sub.auth }, payload);
    } catch {
      result = 'retry'; // um sender que lança não pode prender nem duplicar o lembrete
    }
    if (result === 'gone') {
      await client.query('delete from push_subscriptions where id = $1', [sub.id]);
      alive--;
    } else if (result === 'ok') {
      anyOk = true;
    }
  }

  if (anyOk) {
    await client.query(`update reminders set status = 'sent', sent_at = $2, updated_at = $2 where id = $1`, [row.id, now]);
    if (row.recurrence?.freq === 'interval') await supersedePrevious(client, row, now);
    if (next && row.recurrence) await continueSeries(client, row, next);
    return 'sent';
  }
  if (alive === 0) return fail('no_subscription', next);

  const attempts = row.attempts + 1;
  if (attempts >= maxAttempts) return fail('delivery_failed', next, attempts);

  const delayMs = Math.min(BACKOFF_BASE_MS * 2 ** row.attempts, BACKOFF_CAP_MS);
  await client.query(`update reminders set attempts = $2, notify_at = $3, updated_at = $4 where id = $1`, [
    row.id,
    attempts,
    new Date(now.getTime() + delayMs),
    now,
  ]);
  return 'retried';
}
