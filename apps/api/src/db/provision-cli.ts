import { z } from 'zod';
import { provisionDatabase } from './provision.js';

const env = z
  .object({
    MIGRATION_DATABASE_URL: z.string().min(1),
    APP_DB_PASSWORD: z.string().min(16),
    WORKER_DB_PASSWORD: z.string().min(16),
  })
  .safeParse(process.env);

if (!env.success) {
  // Só os nomes das variáveis: nunca o valor delas.
  const names = [...new Set(env.error.issues.map((i) => i.path.join('.')))].join(', ');
  console.error(`Variáveis ausentes ou inválidas: ${names} (as senhas precisam de 16 caracteres ou mais).`);
  process.exit(2);
}

try {
  await provisionDatabase(env.data.MIGRATION_DATABASE_URL, {
    app: env.data.APP_DB_PASSWORD,
    worker: env.data.WORKER_DB_PASSWORD,
  });
  console.log('Banco pronto: migrações aplicadas e papéis lembra_app e lembra_worker com login.');
} catch (err) {
  console.error(`Falha ao preparar o banco: ${err instanceof Error ? err.message : 'erro desconhecido'}`);
  process.exit(1);
}
