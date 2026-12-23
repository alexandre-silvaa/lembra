import type { PoolClient } from 'pg';

export type SeriesSource = {
  id: string;
  user_id: string;
  series_id: string;
  title_enc: Buffer;
  note_enc: Buffer | null;
  timezone: string;
  due_at: Date;
  recurrence: unknown;
};

/**
 * A partir de quando procurar a próxima ocorrência: agora ou, se a pessoa já concluiu antes da hora uma
 * ocorrência futura, o horário dela. Sem isso, um adiado mais antigo agendaria de novo a que já foi feita.
 */
export async function resumeAfter(client: PoolClient, row: { id: string; series_id: string }, now: Date): Promise<Date> {
  const r = await client.query<{ due_at: Date | null }>(
    "select max(due_at) as due_at from reminders where series_id = $1 and id <> $2 and status <> 'pending'",
    [row.series_id, row.id],
  );
  const handled = r.rows[0]?.due_at;
  return handled && handled > now ? handled : now;
}

/**
 * Cria a próxima ocorrência de uma série, a menos que ela já tenha outra pendente mais nova que a linha de
 * origem. Uma mais antiga foi adiada e não conta: ela pode estar marcada para amanhã, e a série ficaria muda
 * até lá. Única fonte dessa regra: o worker, "concluir" e a edição passam por aqui.
 */
export async function continueSeries(client: PoolClient, row: SeriesSource, next: Date): Promise<void> {
  await client.query(
    `insert into reminders (user_id, series_id, title_enc, note_enc, due_at, timezone, recurrence, notify_at)
     select $1::uuid, $2::uuid, $3::bytea, $4::bytea, $5::timestamptz, $6::text, $7::jsonb, $5::timestamptz
     where not exists (
       select 1 from reminders where series_id = $2::uuid and status = 'pending' and id <> $8::uuid and due_at > $9::timestamptz
     )`,
    [row.user_id, row.series_id, row.title_enc, row.note_enc, next, row.timezone, JSON.stringify(row.recurrence), row.id, row.due_at],
  );
}

/**
 * Na repetição por intervalo só o aviso mais recente fica ativo: os anteriores não concluídos (enviados ou
 * adiados) vão para o histórico. Só depois de um envio que deu certo: numa falha, o adiado ainda vai tocar.
 */
export async function supersedePrevious(
  client: PoolClient,
  row: { id: string; series_id: string; due_at: Date },
  now: Date,
): Promise<void> {
  await client.query(
    `update reminders set status = 'cancelled', updated_at = $4
     where series_id = $1 and id <> $2 and due_at < $3 and status in ('sent', 'pending')`,
    [row.series_id, row.id, row.due_at, now],
  );
}
