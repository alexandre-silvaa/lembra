import type { Query } from '@tanstack/react-query';
import type { PersistedClient, Persister } from '@tanstack/react-query-persist-client';
import { del, delMany, get, keys, set } from 'idb-keyval';
import config from '@/shared/config';

const PREFIX = 'lembra-cache:';
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** Só lembretes que já carregaram com sucesso vão para o aparelho; nada de sessão, erro ou carga em andamento. */
export const shouldDehydrateQuery = (query: Query): boolean =>
  query.queryKey[0] === 'reminders' && query.queryKey[2] !== 'one' && query.state.status === 'success';

// Cada logout encerra a "geração" dos persisters: gravação atrasada (throttle) de quem já saiu é descartada.
let generation = 0;

/** Um registro por usuário: quem entra depois no mesmo aparelho nunca lê o cache do anterior. */
export function createPersister(userId: string): Persister {
  const key = `${PREFIX}${userId}`;
  const born = generation;
  return {
    persistClient: async (client: PersistedClient) => {
      if (born === generation) await set(key, client);
    },
    restoreClient: () => get<PersistedClient>(key),
    removeClient: () => del(key),
  };
}

export function createPersistOptions(userId: string) {
  return {
    persister: createPersister(userId),
    maxAge: MAX_AGE_MS,
    buster: config.APP.VERSION,
    dehydrateOptions: { shouldDehydrateQuery },
  };
}

/** Logout e sessão expirada: apaga o cache de todos os usuários deste aparelho. */
export async function clearPersistedCache(): Promise<void> {
  generation++;
  const all = (await keys()).filter((key) => typeof key === 'string' && key.startsWith(PREFIX));
  await delMany(all);
}
