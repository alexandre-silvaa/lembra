import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);

export const RAIZ = fileURLToPath(new URL('../..', import.meta.url));

/** Roda o docker e devolve a saída padrão. Em caso de erro, a mensagem traz o que o comando escreveu. */
export async function docker(...args) {
  const { stdout } = await run('docker', args, { cwd: RAIZ, maxBuffer: 64 * 1024 * 1024 });
  return stdout.trim();
}

/** Repete `fn` até ela não lançar erro; passado o prazo, lança o último. */
export async function esperar(fn, ms = 30_000) {
  const limite = Date.now() + ms;
  for (;;) {
    try {
      return await fn();
    } catch (err) {
      if (Date.now() > limite) throw err;
      await new Promise((r) => setTimeout(r, 300));
    }
  }
}

export const sufixo = () => Math.random().toString(36).slice(2, 8);
