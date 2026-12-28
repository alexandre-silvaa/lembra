import { act, renderHook, waitFor } from '@testing-library/react';
import { delay, http as mswHttp, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import type { IReminderApi } from '@/shared/@types/api';
import { server } from '@/test/server';
import { createWrapper } from '@/test/wrapper';
import { useHistory } from './use-history';
import { useReminder } from './use-reminder';
import { useReminderMutations } from './use-reminder-mutations';
import { useReminders } from './use-reminders';

const make = (id: string, dueAt = '2026-12-16T11:00:00.000Z'): IReminderApi => ({
  id,
  title: id,
  note: null,
  dueAt,
  timezone: 'America/Sao_Paulo',
  recurrence: null,
  status: 'pending',
});

function pendingServer(initial: IReminderApi[]) {
  const state = { items: initial, listCalls: 0 };
  server.use(
    mswHttp.get('/api/reminders', ({ request }) => {
      if (new URL(request.url).searchParams.get('status') !== 'pending') return HttpResponse.json({ items: [], nextCursor: null });
      state.listCalls++;
      return HttpResponse.json({ items: state.items, nextCursor: null });
    }),
  );
  return state;
}

const setup = (userId = 'u1') => {
  const wrapper = createWrapper({ userId });
  const view = renderHook(() => ({ list: useReminders(), mutations: useReminderMutations() }), { wrapper: wrapper.wrapper });
  return { ...view, ...wrapper };
};

describe('useReminders e mutações', () => {
  it('complete é otimista (some antes da resposta) e volta se a API falhar', async () => {
    pendingServer([make('a'), make('b')]);
    server.use(
      mswHttp.post('/api/reminders/a/complete', async () => {
        await delay(150);
        return new HttpResponse(null, { status: 500 });
      }),
    );
    const { result, notify } = setup();
    await waitFor(() => expect(result.current.list.data).toHaveLength(2));

    act(() => result.current.mutations.complete.mutate('a'));
    await waitFor(() => expect(result.current.list.data?.map((r) => r.id)).toEqual(['b']));

    await waitFor(() => expect(notify).toHaveBeenCalledOnce());
    await waitFor(() => expect(result.current.list.data?.map((r) => r.id)).toEqual(['a', 'b']));
  });

  it('snooze marca o lembrete como pendente com novo horário de aviso antes da resposta', async () => {
    pendingServer([{ ...make('a'), status: 'sent' }]);
    server.use(
      mswHttp.post('/api/reminders/a/snooze', async () => {
        await delay(150);
        return HttpResponse.json(make('a'));
      }),
    );
    const { result } = setup();
    await waitFor(() => expect(result.current.list.data).toHaveLength(1));
    const before = Date.now();
    act(() => result.current.mutations.snooze.mutate({ id: 'a', minutes: 10 }));
    await waitFor(() => expect(result.current.list.data?.[0]?.status).toBe('pending'));
    const notifyAt = new Date(result.current.list.data![0]!.notifyAt!).getTime();
    expect(notifyAt).toBeGreaterThanOrEqual(before + 10 * 60_000 - 1000);
    // Espera a resposta: a busca que vem depois dela cairia no teste seguinte.
    await waitFor(() => expect(result.current.mutations.snooze.isSuccess).toBe(true));
  });

  it('create invalida a lista e o novo lembrete aparece', async () => {
    const state = pendingServer([make('a')]);
    server.use(
      mswHttp.post('/api/reminders', async () => {
        state.items = [...state.items, make('novo')];
        return HttpResponse.json(make('novo'), { status: 201 });
      }),
    );
    const { result } = setup();
    await waitFor(() => expect(result.current.list.data).toHaveLength(1));
    await act(() =>
      result.current.mutations.create.mutateAsync({ title: 'novo', dueAt: make('x').dueAt, timezone: 'America/Sao_Paulo', recurrence: null }),
    );
    await waitFor(() => expect(result.current.list.data?.map((r) => r.id)).toEqual(['a', 'novo']));
  });

  it('a chave de cache inclui o usuário: outro usuário não reaproveita o cache', async () => {
    const state = pendingServer([make('a')]);
    const first = createWrapper({ userId: 'u1' });
    const one = renderHook(() => useReminders(), { wrapper: first.wrapper });
    await waitFor(() => expect(one.result.current.data).toHaveLength(1));
    one.unmount();
    expect(state.listCalls).toBe(1);

    // O mesmo QueryClient com outro usuário precisa buscar de novo (dados ainda estão frescos para u1).
    const second = createWrapper({ userId: 'u2', client: first.queryClient });
    const two = renderHook(() => useReminders(), { wrapper: second.wrapper });
    await waitFor(() => expect(two.result.current.data).toHaveLength(1));
    expect(state.listCalls).toBe(2);
  });
});

describe('o que é buscado depois de salvar', () => {
  /** Responde por qualquer lembrete e anota cada GET. */
  function recordGets() {
    const state = { gets: [] as string[], title: 'antigo' };
    server.use(
      mswHttp.get('/api/reminders', ({ request }) => {
        state.gets.push(new URL(request.url).searchParams.get('status')!);
        return HttpResponse.json({ items: [], nextCursor: null });
      }),
      mswHttp.get('/api/reminders/:id', ({ params }) => {
        state.gets.push(String(params.id));
        return HttpResponse.json({ ...make(String(params.id)), title: state.title });
      }),
      mswHttp.post('/api/reminders', () => HttpResponse.json(make('novo'), { status: 201 })),
      mswHttp.patch('/api/reminders/:id', ({ params }) => HttpResponse.json(make(String(params.id)))),
      mswHttp.delete('/api/reminders/:id', () => new HttpResponse(null, { status: 204 })),
    );
    return state;
  }
  const body = { title: 'novo', dueAt: make('x').dueAt, timezone: 'America/Sao_Paulo', recurrence: null };
  const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 100)));

  it('criar atualiza a lista fechada, mas não rebusca lembretes abertos antes nem o histórico fechado', async () => {
    const state = recordGets();
    const { wrapper } = createWrapper();
    const visited = renderHook(() => ({ one: useReminder('a'), history: useHistory(), list: useReminders() }), { wrapper });
    await waitFor(() => expect([...state.gets].sort()).toEqual(['a', 'history', 'pending']));
    await waitFor(() => expect(visited.result.current.one.isSuccess).toBe(true));
    visited.unmount();
    state.gets.length = 0;

    const { result } = renderHook(() => useReminderMutations(), { wrapper });
    await act(() => result.current.create.mutateAsync(body));
    await settle();
    expect(state.gets).toEqual(['pending']);
  });

  it('excluir não busca de novo o lembrete que acabou de sair', async () => {
    const state = recordGets();
    const { wrapper } = createWrapper();
    const { result } = renderHook(() => ({ one: useReminder('a'), mutations: useReminderMutations(), list: useReminders() }), { wrapper });
    await waitFor(() => expect(result.current.one.isSuccess).toBe(true));
    await waitFor(() => expect(result.current.list.isSuccess).toBe(true));
    state.gets.length = 0;
    await act(() => result.current.mutations.remove.mutateAsync('a'));
    await settle();
    expect(state.gets).toEqual(['pending']);
  });

  it('reabrir um lembrete depois de salvar nunca mostra o conteúdo antigo', async () => {
    const state = recordGets();
    const { wrapper } = createWrapper();
    const first = renderHook(() => ({ one: useReminder('a'), mutations: useReminderMutations() }), { wrapper });
    await waitFor(() => expect(first.result.current.one.data?.title).toBe('antigo'));
    state.title = 'corrigido';
    await act(() => first.result.current.mutations.update.mutateAsync({ id: 'a', body: { title: 'corrigido' } }));
    first.unmount();
    await settle();

    const titles: (string | undefined)[] = [];
    const again = renderHook(() => {
      const query = useReminder('a');
      titles.push(query.data?.title);
      return query;
    }, { wrapper });
    await waitFor(() => expect(again.result.current.data?.title).toBe('corrigido'));
    expect(titles).not.toContain('antigo');
  });

  it('o histórico aberto é atualizado', async () => {
    const state = recordGets();
    const { wrapper } = createWrapper();
    const { result } = renderHook(() => ({ history: useHistory(), mutations: useReminderMutations() }), { wrapper });
    await waitFor(() => expect(state.gets).toEqual(['history']));
    await act(() => result.current.mutations.create.mutateAsync(body));
    await waitFor(() => expect(state.gets).toEqual(['history', 'history']));
  });
});

describe('useHistory', () => {
  it('carrega a primeira página, junta a próxima pelo cursor e para quando acaba', async () => {
    const cursors: (string | null)[] = [];
    const done = (id: string): IReminderApi => ({ ...make(id), status: 'done' });
    server.use(
      mswHttp.get('/api/reminders', ({ request }) => {
        const url = new URL(request.url);
        cursors.push(url.searchParams.get('cursor'));
        return url.searchParams.get('cursor') === 'c1'
          ? HttpResponse.json({ items: [done('h3')], nextCursor: null })
          : HttpResponse.json({ items: [done('h1'), done('h2')], nextCursor: 'c1' });
      }),
    );
    const { wrapper } = createWrapper();
    const { result } = renderHook(() => useHistory(), { wrapper });
    await waitFor(() => expect(result.current.items.map((i) => i.id)).toEqual(['h1', 'h2']));
    expect(result.current.hasMore).toBe(true);
    await act(() => result.current.loadNextPage());
    await waitFor(() => expect(result.current.items.map((i) => i.id)).toEqual(['h1', 'h2', 'h3']));
    expect(result.current.hasMore).toBe(false);
    expect(cursors).toEqual([null, 'c1']);
  });
});
