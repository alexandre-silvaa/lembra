import pg from 'pg';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createPool(url: string, options: { max?: number } = {}): pg.Pool {
  const pool = new pg.Pool({ connectionString: url, max: options.max ?? 10 });
  // Uma conexão ociosa que cai não pode derrubar o processo; só a mensagem é registrada.
  pool.on('error', (err) => {
    console.error('Erro em conexão ociosa do banco:', err.message);
  });
  return pool;
}

/** Executa `fn` numa transação; confirma se terminar e desfaz se lançar erro. */
export async function withTx<T>(pool: pg.Pool, fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Executa `fn` numa transação em que o Postgres sabe quem é o usuário (RLS).
 * O valor vale só até o fim da transação (`set_config(..., true)`).
 */
export async function withUser<T>(
  pool: pg.Pool,
  userId: string,
  fn: (client: pg.PoolClient) => Promise<T>,
): Promise<T> {
  if (!UUID.test(userId)) {
    throw new Error('userId inválido.');
  }
  return withTx(pool, async (client) => {
    await client.query(`select set_config('app.user_id', $1, true)`, [userId]);
    return fn(client);
  });
}
