import type { Pool, PoolClient } from 'pg';
import { decryptField, encryptField, unwrapKey } from '../crypto/field.js';
import { withUser } from '../db/pool.js';
import { nextOccurrenceAfter, type Recurrence } from './recurrence.js';
import { anchored, assertEndsAfter, assertInsideWindow, buildRecurrence, type RecurrenceInput } from './schedule.js';
import { continueSeries, resumeAfter } from './series.js';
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
  /** Quando o aviso dispara; muda ao adiar. */
  notifyAt: string;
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
    notifyAt: row.notify_at.toISOString(),
  };
}

export type CreateInput = {
  title: string;
  note?: string | null | undefined;
  dueAt: Date;
  timezone: string;
  recurrence?: RecurrenceInput | null | undefined;
};

/** Lança InvalidScheduleError se a repetição não combina com o horário. */
export async function createReminder(ctx: RepoContext, userId: string, input: CreateInput): Promise<ReminderDto> {
  const recurrence = input.recurrence ? buildRecurrence(input.recurrence, input.dueAt, input.timezone) : null;
  if (recurrence) {
    assertEndsAfter(recurrence, input.dueAt);
    assertInsideWindow(recurrence, input.dueAt, input.timezone);
  }
  return withUser(ctx.pool, userId, async (client) => {
    const key = await userDataKey(client, ctx.masterKey, userId);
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
  recurrence?: RecurrenceInput | null;
};

/** A repetição depois da edição. O que a pessoa não mudou (término, dia e horário fixados) é mantido. */
function editedRecurrence(row: Row, patch: PatchInput, dueAt: Date, timezone: string): Recurrence | null {
  const current = row.recurrence;
  const moved = patch.dueAt !== undefined || patch.timezone !== undefined;
  if (patch.recurrence === null) return null;
  if (patch.recurrence === undefined) {
    if (!current || current.freq === 'interval' || !moved) return current;
    return anchored(current.freq, dueAt, timezone, current.until);
  }
  const next = buildRecurrence(patch.recurrence, dueAt, timezone, current);
  if (moved || next.freq === 'interval' || next.freq !== current?.freq) return next;
  // Só o término mudou: um mensal do dia 31 editado em fevereiro não pode virar dia 28.
  return { ...next, anchorDay: current.anchorDay ?? next.anchorDay, anchorTime: current.anchorTime ?? next.anchorTime };
}

/**
 * Texto e recorrência são da série, não da linha: editar uma ocorrência tem que valer para as pendentes,
 * senão uma dose corrigida continuaria avisando a antiga e "não repetir" continuaria disparando.
 */
async function syncSeries(
  client: PoolClient,
  row: Row & { user_id: string },
  previous: Recurrence | null,
  patch: PatchInput,
  now: Date,
): Promise<void> {
  const { recurrence } = row;
  const reschedule = patch.dueAt !== undefined;
  const others = "series_id = $1 and id <> $2 and status = 'pending'";
  if (patch.title !== undefined) {
    await client.query(`update reminders set title_enc = $3, updated_at = now() where ${others}`, [row.series_id, row.id, row.title_enc]);
  }
  if (patch.note !== undefined) {
    await client.query(`update reminders set note_enc = $3, updated_at = now() where ${others}`, [row.series_id, row.id, row.note_enc]);
  }

  const interval = recurrence?.freq === 'interval' || previous?.freq === 'interval';
  if (patch.recurrence === undefined && !(interval && reschedule)) return;

  // No intervalo os horários dependem da ocorrência editada: a pendente é refeita, não ajustada.
  if (!recurrence || interval) {
    await client.query(`delete from reminders where ${others}`, [row.series_id, row.id]);
  } else {
    const siblings = await client.query<{ id: string; due_at: Date }>(
      `select id, due_at from reminders where ${others} for update`,
      [row.series_id, row.id],
    );
    for (const sibling of siblings.rows) {
      if (recurrence.until && sibling.due_at >= new Date(recurrence.until)) {
        await client.query('delete from reminders where id = $1', [sibling.id]);
        continue;
      }
      const same = previous?.freq === recurrence.freq;
      await client.query('update reminders set recurrence = $2::jsonb, updated_at = now() where id = $1', [
        sibling.id,
        JSON.stringify(same ? recurrence : anchored(recurrence.freq, sibling.due_at, row.timezone, recurrence.until)),
      ]);
    }
  }

  // Uma ocorrência já enviada não passa mais pelo worker: se a série não tem próxima, ela nasce aqui.
  if (recurrence && row.status !== 'pending') {
    const next = nextOccurrenceAfter(row.due_at, row.timezone, recurrence, await resumeAfter(client, row, now));
    if (next) await continueSeries(client, row, next);
  }
}

export async function updateReminder(
  ctx: RepoContext,
  userId: string,
  id: string,
  patch: PatchInput,
  now: Date = new Date(),
): Promise<ReminderDto | null> {
  return withUser(ctx.pool, userId, async (client) => {
    const found = await client.query<Row>(`select ${COLUMNS} from reminders where id = $1 for update`, [id]);
    const row = found.rows[0];
    if (!row) return null;
    const key = await userDataKey(client, ctx.masterKey, userId);

    const dueAt = patch.dueAt ?? row.due_at;
    const timezone = patch.timezone ?? row.timezone;
    const reschedule = patch.dueAt !== undefined;
    const recurrence = editedRecurrence(row, patch, dueAt, timezone);
    if (recurrence && (reschedule || patch.timezone !== undefined || patch.recurrence !== undefined)) {
      assertEndsAfter(recurrence, dueAt);
      // Um aviso que já saiu pode ficar fora da faixa nova: ela vale a partir do próximo.
      if (reschedule || row.status === 'pending') assertInsideWindow(recurrence, dueAt, timezone);
    }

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

    await syncSeries(client, { ...r.rows[0]!, user_id: userId }, row.recurrence, patch, now);
    return toDto(r.rows[0]!, key);
  });
}

/**
 * Excluir um aviso ativo que se repete encerra a série, como a confirmação diz: as pendentes somem e as já
 * enviadas perdem a repetição, senão adiar uma delas recomeçaria tudo. Um item do histórico sai sozinho.
 */
export async function deleteReminder(ctx: RepoContext, userId: string, id: string): Promise<boolean> {
  return withUser(ctx.pool, userId, async (client) => {
    const found = await client.query<Row>(`select ${COLUMNS} from reminders where id = $1 for update`, [id]);
    const row = found.rows[0];
    if (!row) return false;
    if (row.recurrence && PENDING_SCOPE.includes(row.status)) {
      // Espera o worker terminar um envio da série: a próxima criada por ele precisa ser vista abaixo.
      await client.query("select id from reminders where series_id = $1 and status = 'pending' order by id for update", [row.series_id]);
      await client.query("delete from reminders where series_id = $1 and status = 'pending'", [row.series_id]);
      await client.query(
        "update reminders set recurrence = null, updated_at = now() where series_id = $1 and status in ('sent', 'failed')",
        [row.series_id],
      );
    }
    await client.query('delete from reminders where id = $1', [id]);
    return true;
  });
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
      const next = nextOccurrenceAfter(row.due_at, row.timezone, row.recurrence, await resumeAfter(client, row, now));
      if (next) await continueSeries(client, { ...row, user_id: userId }, next);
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
