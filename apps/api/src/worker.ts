import pino from 'pino';
import { loadWorkerConfig } from './config.js';
import { createPool } from './db/pool.js';
import { createWebPushSender } from './push/sender.js';
import { startWorker } from './worker/loop.js';

const POLL_INTERVAL_MS = 5000;

const config = loadWorkerConfig(process.env);
const log = pino({ level: 'info' });
const pool = createPool(config.databaseUrl);

const controller = new AbortController();
const stop = () => controller.abort();
process.once('SIGTERM', stop);
process.once('SIGINT', stop);

log.info('worker iniciado');
await startWorker(
  {
    pool,
    masterKey: config.masterKey,
    actionSecret: config.jwtSecret,
    sender: createWebPushSender(config.vapid),
    now: () => new Date(),
    log,
  },
  { intervalMs: POLL_INTERVAL_MS, signal: controller.signal },
);
await pool.end();
log.info('worker encerrado');
