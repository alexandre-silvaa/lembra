import type { PoolClient } from 'pg';

export type SeriesSource = {
  id: string;
  user_id: string;
  series_id: string;
  title_enc: Buffer;
  note_enc: Buffer | null;
  timezone: string;
  recurrence: unknown;
};

/**
 * Cria a próxima ocorrência de uma série, a menos que ela já tenha outra pendente (fora a própria
 * linha de origem). Única fonte dessa regra: o worker e "concluir" passam por aqui, e dois caminhos
 * (enviar e depois adiar e concluir) nunca podem deixar duas pendentes na mesma série.
 */
export async function continueSeries(client: PoolClient, row: SeriesSource, next: Date): Promise<void> {
  await client.query(
    `insert into reminders (user_id, series_id, title_enc, note_enc, due_at, timezone, recurrence, notify_at)
     select $1::uuid, $2::uuid, $3::bytea, $4::bytea, $5::timestamptz, $6::text, $7::jsonb, $5::timestamptz
     where not exists (
       select 1 from reminders where series_id = $2::uuid and status = 'pending' and id <> $8::uuid
     )`,
    [row.user_id, row.series_id, row.title_enc, row.note_enc, next, row.timezone, JSON.stringify(row.recurrence), row.id],
  );
}

/**
 * Na repetição por intervalo só o aviso mais recente fica ativo: os anteriores não concluídos (enviados ou
 * adiados) vão para o histórico. Roda antes de `continueSeries`: um adiado ainda pendente impediria a próxima.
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
