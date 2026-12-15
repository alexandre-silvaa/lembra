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
