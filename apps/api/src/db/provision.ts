import pg from 'pg';
import { runMigrations } from './migrate.js';

export type RolePasswords = { app: string; worker: string };

/** O texto da senha vai como literal SQL escapado: aspas e barras invertidas não fecham o literal. */
export function alterRoleSql(role: 'lembra_app' | 'lembra_worker', password: string): string {
  return `alter role ${role} login password ${pg.escapeLiteral(password)}`;
}

/**
 * Deixa um banco pronto para a API e o worker: aplica as migrações e habilita o login dos papéis
 * `lembra_app` e `lembra_worker`. Idempotente. A conexão precisa ser de um usuário administrador
 * (cria papéis e tabelas e ignora a RLS, requisito da função claim_push_subscription).
 */
export async function provisionDatabase(adminUrl: string, passwords: RolePasswords): Promise<void> {
  await runMigrations(adminUrl);
  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  try {
    await client.query(alterRoleSql('lembra_app', passwords.app));
    await client.query(alterRoleSql('lembra_worker', passwords.worker));
  } finally {
    await client.end();
  }
}
