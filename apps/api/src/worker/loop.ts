import { DEFAULT_BATCH_SIZE, processDueReminders, type ProcessDeps } from './process-due.js';

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done, { once: true });
  });
}

/**
 * Repete `processDueReminders` a cada `intervalMs` até o sinal disparar. Uma falha num ciclo
 * (banco fora do ar, por exemplo) é registrada e o laço continua; se o ciclo esgotou o lote,
 * ainda há fila e o próximo começa sem esperar.
 */
export async function startWorker(
  deps: ProcessDeps,
  opts: { intervalMs: number; signal: AbortSignal },
): Promise<void> {
  const batchSize = deps.batchSize ?? DEFAULT_BATCH_SIZE;
  while (!opts.signal.aborted) {
    let processed = 0;
    try {
      const result = await processDueReminders(deps);
      processed = result.sent + result.retried + result.failed;
    } catch (err) {
      deps.log?.error(
        { reason: err instanceof Error ? err.message.slice(0, 200) : 'desconhecido' },
        'ciclo do worker falhou; tentará de novo',
      );
    }
    if (processed >= batchSize) continue;
    await sleep(opts.intervalMs, opts.signal);
  }
}
