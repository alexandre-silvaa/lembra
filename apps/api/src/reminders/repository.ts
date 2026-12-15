import { DateTime } from 'luxon';
import type { Pool, PoolClient } from 'pg';
import { decryptField, encryptField, unwrapKey } from '../crypto/field.js';
import { withUser } from '../db/pool.js';
import { nextOccurrence, type Recurrence } from './recurrence.js';
import { encodeCursor, type Cursor } from './schemas.js';

export type ReminderStatus = 'pending' | 'sent' | 'done' | 'failed' | 'cancelled';

export type ReminderDto = {
  id: string;
  title: string;
  note: string | null;
  dueAt: string;
  timezone: string;
  recurrence: Recurrence | null;
  status: ReminderStatus;
};

export type RepoContext = { pool: Pool; masterKey: Buffer };

type Row = {
  id: string;
  series_id: string;
  title_enc: Buffer;
  note_enc: Buffer | null;
  due_at: Date;
  timezone: string;
  recurrence: Recurrence | null;
  status: ReminderStatus;
  notify_at: Date;
  attempts: number;
  sent_at: Date | null;
  failure_reason: string | null;
};

const COLUMNS =
  'id, series_id, title_enc, note_enc, due_at, timezone, recurrence, status, notify_at, attempts, sent_at, failure_reason';

const PENDING_SCOPE = ['pending', 'sent'];
const HISTORY_SCOPE = ['done', 'failed', 'cancelled'];
const MAX_CATCH_UP_STEPS = 5000;

async function userDataKey(client: PoolClient, masterKey: Buffer, userId: string): Promise<Buffer> {
  const r = await client.query<{ data_key_enc: Buffer }>('select data_key_enc from users where id = $1', [userId]);
  const row = r.rows[0];
  if (!row) throw new Error('Usuário não encontrado.');
  return unwrapKey(masterKey, row.data_key_enc);
}

function toDto(row: Row, key: Buffer): ReminderDto {
  return {
    id: row.id,
    title: decryptField(key, row.title_enc),
    note: row.note_enc ? decryptField(key, row.note_enc) : null,
    dueAt: row.due_at.toISOString(),
    timezone: row.timezone,
    recurrence: row.recurrence,
    status: row.status,
  };
}

/** Fixa o dia (no mensal) e o horário local da série a partir da primeira ocorrência. */
function anchored(freq: Recurrence['freq'], firstDue: Date, timezone: string): Recurrence {
  const local = DateTime.fromJSDate(firstDue, { zone: timezone });
  const anchorTime = local.toFormat('HH:mm');
  return freq === 'monthly' ? { freq, anchorDay: local.day, anchorTime } : { freq, anchorTime };
}

export type CreateInput = {
  title: string;
  note?: string | null | undefined;
  dueAt: Date;
  timezone: string;
  recurrence?: { freq: Recurrence['freq'] } | null | undefined;
};

export async function createReminder(ctx: RepoContext, userId: string, input: CreateInput): Promise<ReminderDto> {
  return withUser(ctx.pool, userId, async (client) => {
    const key = await userDataKey(client, ctx.masterKey, userId);
    const recurrence = input.recurrence ? anchored(input.recurrence.freq, input.dueAt, input.timezone) : null;
    const r = await client.query<Row>(
      `insert into reminders (user_id, title_enc, note_enc, due_at, timezone, recurrence, notify_at)
       values ($1, $2, $3, $4, $5, $6::jsonb, $4)
       returning ${COLUMNS}`,
      [
        userId,
        encryptField(key, input.title),
        input.note ? encryptField(key, input.note) : null,
        input.dueAt,
        input.timezone,
        recurrence ? JSON.stringify(recurrence) : null,
      ],
    );
    return toDto(r.rows[0]!, key);
  });
}

export async function listReminders(
  ctx: RepoContext,
  userId: string,
  scope: 'pending' | 'history',
  limit: number,
  cursor: Cursor | null,
): Promise<{ items: ReminderDto[]; nextCursor: string | null }> {
  const ascending = scope === 'pending';
  const statuses = ascending ? PENDING_SCOPE : HISTORY_SCOPE;
  const compare = ascending ? '>' : '<';
  const order = ascending ? 'asc' : 'desc';

  return withUser(ctx.pool, userId, async (client) => {
    const key = await userDataKey(client, ctx.masterKey, userId);
    const params: unknown[] = [statuses, limit + 1];
    let after = '';
    if (cursor) {
      params.push(cursor.dueAt, cursor.id);
      after = `and (due_at, id) ${compare} ($3, $4)`;
    }
    const r = await client.query<Row>(
      `select ${COLUMNS} from reminders
       where status = any($1::text[]) ${after}
       order by due_at ${order}, id ${order}
       limit $2`,
      params,
    );
    const page = r.rows.slice(0, limit);
    const last = page[page.length - 1];
    const hasMore = r.rows.length > limit && last !== undefined;
    return {
      items: page.map((row) => toDto(row, key)),
      nextCursor: hasMore ? encodeCursor({ dueAt: last.due_at, id: last.id }) : null,
    };
  });
}

export async function getReminder(ctx: RepoContext, userId: string, id: string): Promise<ReminderDto | null> {
  return withUser(ctx.pool, userId, async (client) => {
    const r = await client.query<Row>(`select ${COLUMNS} from reminders where id = $1`, [id]);
    const row = r.rows[0];
    if (!row) return null;
    return toDto(row, await userDataKey(client, ctx.masterKey, userId));
  });
}

export type PatchInput = {
  title?: string;
  note?: string | null;
  dueAt?: Date;
  timezone?: string;
  recurrence?: { freq: Recurrence['freq'] } | null;
};

export async function updateReminder(
  ctx: RepoContext,
  userId: string,
  id: string,
  patch: PatchInput,
): Promise<ReminderDto | null> {
  return withUser(ctx.pool, userId, async (client) => {
    const found = await client.query<Row>(`select ${COLUMNS} from reminders where id = $1 for update`, [id]);
    const row = found.rows[0];
    if (!row) return null;
    const key = await userDataKey(client, ctx.masterKey, userId);

    const dueAt = patch.dueAt ?? row.due_at;
    const timezone = patch.timezone ?? row.timezone;
    const freq = patch.recurrence === undefined ? row.recurrence?.freq : patch.recurrence?.freq;
    const schedulingChanged =
      patch.dueAt !== undefined || patch.timezone !== undefined || patch.recurrence !== undefined;
    const recurrence = !freq ? null : schedulingChanged ? anchored(freq, dueAt, timezone) : row.recurrence;
    const reschedule = patch.dueAt !== undefined;

    const noteEnc =
      patch.note === undefined ? row.note_enc : patch.note === null ? null : encryptField(key, patch.note);

    const r = await client.query<Row>(
      `update reminders set
         title_enc = $2, note_enc = $3, due_at = $4, timezone = $5, recurrence = $6::jsonb,
         status = $7, notify_at = $8, attempts = $9, sent_at = $10, failure_reason = $11, updated_at = now()
       where id = $1
       returning ${COLUMNS}`,
      [
        id,
        patch.title === undefined ? row.title_enc : encryptField(key, patch.title),
        noteEnc,
        dueAt,
        timezone,
        recurrence ? JSON.stringify(recurrence) : null,
        reschedule ? 'pending' : row.status,
        reschedule ? dueAt : row.notify_at,
        reschedule ? 0 : row.attempts,
        reschedule ? null : row.sent_at,
        reschedule ? null : row.failure_reason,
      ],
    );
    return toDto(r.rows[0]!, key);
  });
}

export async function deleteReminder(ctx: RepoContext, userId: string, id: string): Promise<boolean> {
  return withUser(ctx.pool, userId, async (client) => {
    const r = await client.query('delete from reminders where id = $1', [id]);
    return (r.rowCount ?? 0) > 0;
  });
}

/** Próxima ocorrência estritamente depois de `now`: não acumula atrasos de uma série esquecida. */
function nextAfter(row: Row, recurrence: Recurrence, now: Date): Date {
  let due = nextOccurrence(row.due_at, row.timezone, recurrence);
  for (let i = 0; due <= now && i < MAX_CATCH_UP_STEPS; i++) {
    due = nextOccurrence(due, row.timezone, recurrence);
  }
  return due;
}

export async function completeReminder(
  ctx: RepoContext,
  userId: string,
  id: string,
  now: Date,
): Promise<ReminderDto | null> {
  return withUser(ctx.pool, userId, async (client) => {
    const found = await client.query<Row>(`select ${COLUMNS} from reminders where id = $1 for update`, [id]);
    const row = found.rows[0];
    if (!row) return null;
    const key = await userDataKey(client, ctx.masterKey, userId);
    if (row.status === 'done') return toDto(row, key);

    // Concluir antes da hora não pode encerrar a série: o worker só cria a próxima ao enviar.
    if (row.status === 'pending' && row.recurrence) {
      const next = nextAfter(row, row.recurrence, now);
      await client.query(
        `insert into reminders (user_id, series_id, title_enc, note_enc, due_at, timezone, recurrence, notify_at)
         values ($1, $2, $3, $4, $5, $6, $7::jsonb, $5)`,
        [userId, row.series_id, row.title_enc, row.note_enc, next, row.timezone, JSON.stringify(row.recurrence)],
      );
    }
    const r = await client.query<Row>(
      `update reminders set status = 'done', updated_at = now() where id = $1 returning ${COLUMNS}`,
      [id],
    );
    return toDto(r.rows[0]!, key);
  });
}

export async function snoozeReminder(
  ctx: RepoContext,
  userId: string,
  id: string,
  minutes: number,
  now: Date,
): Promise<ReminderDto | null | 'conflict'> {
  return withUser(ctx.pool, userId, async (client) => {
    const found = await client.query<Row>(`select ${COLUMNS} from reminders where id = $1 for update`, [id]);
    const row = found.rows[0];
    if (!row) return null;
    if (!['pending', 'sent', 'failed'].includes(row.status)) return 'conflict';

    const notifyAt = new Date(now.getTime() + minutes * 60_000);
    const r = await client.query<Row>(
      `update reminders
       set status = 'pending', notify_at = $2, attempts = 0, sent_at = null, failure_reason = null, updated_at = now()
       where id = $1
       returning ${COLUMNS}`,
      [id, notifyAt],
    );
    return toDto(r.rows[0]!, await userDataKey(client, ctx.masterKey, userId));
  });
}
