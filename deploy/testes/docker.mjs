import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);

export const RAIZ = fileURLToPath(new URL('../..', import.meta.url));

/** Roda o docker e devolve a saída padrão. Em caso de erro, a exceção traz `code`, `stdout` e `stderr`. */
export async function docker(...args) {
  return dockerCom({}, ...args);
}

/** O mesmo, com variáveis de ambiente a mais. */
export async function dockerCom(env, ...args) {
  const { stdout } = await run('docker', args, {
    cwd: RAIZ,
    env: { ...process.env, ...env },
    maxBuffer: 64 * 1024 * 1024,
  });
  return stdout.trim();
}

/** Tudo o que um contêiner escreveu, nas duas saídas. */
export async function logs(nome) {
  const { stdout, stderr } = await run('docker', ['logs', nome], { maxBuffer: 64 * 1024 * 1024 });
  return stdout + stderr;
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
