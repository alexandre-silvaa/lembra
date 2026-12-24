import { dehydrate, QueryClient, type Query } from '@tanstack/react-query';
import { persistQueryClientRestore } from '@tanstack/react-query-persist-client';
import { get, keys, set } from 'idb-keyval';
import { describe, expect, it } from 'vitest';
import config from '@/shared/config';
import { clearPersistedCache, createPersister, createPersistOptions, shouldDehydrateQuery } from './persister';

const query = (key: unknown[], status: 'success' | 'error' | 'pending') => ({ queryKey: key, state: { status } }) as unknown as Query;

describe('shouldDehydrateQuery', () => {
  it('guarda só consultas de lembretes que deram certo', () => {
    expect(shouldDehydrateQuery(query(['reminders', 'u1', 'pending'], 'success'))).toBe(true);
    expect(shouldDehydrateQuery(query(['reminders', 'u1', 'pending'], 'error'))).toBe(false);
    expect(shouldDehydrateQuery(query(['reminders', 'u1', 'pending'], 'pending'))).toBe(false);
    expect(shouldDehydrateQuery(query(['me'], 'success'))).toBe(false);
    expect(shouldDehydrateQuery(query(['reminders', 'u1', 'one', 'a'], 'success'))).toBe(false); // o formulário sempre busca o atual
  });
});

async function seed(userId: string, buster = config.APP.VERSION) {
  const client = new QueryClient();
  client.setQueryData(['reminders', userId, 'pending'], [{ id: `de-${userId}` }]);
  client.setQueryData(['outra-coisa'], 'segredo');
  await createPersister(userId).persistClient({ timestamp: Date.now(), buster, clientState: dehydrate(client, { shouldDehydrateQuery }) });
}

describe('persistência por usuário', () => {
  it('grava só lembretes, sob uma chave por usuário', async () => {
    await seed('u1');
    expect(await keys()).toEqual(['lembra-cache:u1']);
    const stored = JSON.stringify(await get('lembra-cache:u1'));
    expect(stored).toContain('de-u1');
    expect(stored).not.toContain('segredo');
  });

  it('o cache do usuário A não é lido ao abrir como usuário B', async () => {
    await seed('A');
    const client = new QueryClient();
    await persistQueryClientRestore({ queryClient: client, ...createPersistOptions('B') });
    expect(client.getQueryData(['reminders', 'A', 'pending'])).toBeUndefined();
    expect(client.getQueriesData({ queryKey: ['reminders'] })).toEqual([]);
  });

  it('restaura os dados do próprio usuário', async () => {
    await seed('A');
    const client = new QueryClient();
    await persistQueryClientRestore({ queryClient: client, ...createPersistOptions('A') });
    expect(client.getQueryData(['reminders', 'A', 'pending'])).toEqual([{ id: 'de-A' }]);
  });

  it('cache de outra versão do app (buster) é descartado', async () => {
    await seed('A', 'versao-antiga');
    const client = new QueryClient();
    await persistQueryClientRestore({ queryClient: client, ...createPersistOptions('A'), buster: 'versao-nova' });
    expect(client.getQueryData(['reminders', 'A', 'pending'])).toBeUndefined();
  });

  it('cache com mais de 7 dias é descartado', async () => {
    const client = new QueryClient();
    client.setQueryData(['reminders', 'A', 'pending'], [1]);
    const old = Date.now() - 8 * 24 * 60 * 60 * 1000;
    const options = createPersistOptions('A');
    await options.persister.persistClient({ timestamp: old, buster: options.buster, clientState: dehydrate(client, options.dehydrateOptions) });
    const fresh = new QueryClient();
    await persistQueryClientRestore({ queryClient: fresh, ...options });
    expect(fresh.getQueryData(['reminders', 'A', 'pending'])).toBeUndefined();
  });

  it('clearPersistedCache apaga o cache de todos os usuários e nada além dele', async () => {
    await seed('A');
    await seed('B');
    await set('outra-chave', 1);
    await clearPersistedCache();
    expect(await keys()).toEqual(['outra-chave']);
  });
});

describe('gravação atrasada depois do logout', () => {
  it('um persister criado antes de clearPersistedCache não grava mais', async () => {
    const persister = createPersister('A');
    await clearPersistedCache();
    await persister.persistClient({ timestamp: Date.now(), buster: config.APP.VERSION, clientState: { mutations: [], queries: [] } });
    expect(await keys()).toEqual([]);
  });
});
