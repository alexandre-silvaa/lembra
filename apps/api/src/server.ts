import { Redis } from 'ioredis';
import { buildApp } from './app.js';
import { loadApiConfig } from './config.js';
import { createPool } from './db/pool.js';

const config = loadApiConfig(process.env);
const pool = createPool(config.databaseUrl);
// Redis fora do ar tem que falhar rápido: o limitador decide entre 503 (/auth) e seguir sem limite.
const redis = new Redis(config.redisUrl, { maxRetriesPerRequest: 1, commandTimeout: 1000 });
redis.on('error', () => undefined); // o limitador já trata a falha de cada comando

const app = await buildApp({ config, pool, redis });

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  app.log.info({ signal }, 'encerrando');
  try {
    await app.close(); // para de aceitar conexões e espera as requisições em andamento
    await pool.end();
    await redis.quit();
    process.exit(0);
  } catch {
    process.exit(1);
  }
}
process.once('SIGTERM', () => void shutdown('SIGTERM'));
process.once('SIGINT', () => void shutdown('SIGINT'));

await app.listen({ host: '0.0.0.0', port: config.port });
