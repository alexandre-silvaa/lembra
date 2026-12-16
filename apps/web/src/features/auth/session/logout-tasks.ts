import type { ILogoutTask } from './types';

const tasks = new Set<ILogoutTask>();

export function registerLogoutTask(task: ILogoutTask): () => void {
  tasks.add(task);
  return () => tasks.delete(task);
}

export async function runLogoutPrepare(): Promise<string | undefined> {
  let endpoint: string | undefined;
  for (const task of tasks) {
    try {
      const result = await task.prepare?.();
      endpoint ??= result?.endpoint;
    } catch {
      // um aparelho sem push ou sem permissão não impede de sair
    }
  }
  return endpoint;
}

export async function runLogoutCleanup(): Promise<void> {
  for (const task of tasks) {
    try {
      await task.cleanup?.();
    } catch {
      // limpar o que der: sair não pode travar
    }
  }
}
