import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useQuery } from '@tanstack/react-query';
import { keys, set } from 'idb-keyval';
import { http as mswHttp, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { useSession } from '@/features/auth';
import { server } from '@/test/server';
import Providers from '../providers';

const ana = { id: 'u1', email: 'ana@exemplo.com', timezone: 'America/Sao_Paulo' };

function Probe() {
  const { status, logout } = useSession();
  const { data } = useQuery({
    queryKey: ['reminders', 'u1', 'pending'],
    queryFn: async () => [] as { id: string }[],
    enabled: false,
  });
  return (
    <div>
      <p>sessão: {status}</p>
      <p>cache: {data ? data.map((r) => r.id).join(',') : 'vazio'}</p>
      <button onClick={() => void logout()}>sair</button>
    </div>
  );
}

const persistedFor = (userId: string) => ({
  timestamp: Date.now(),
  buster: '0.0.0',
  clientState: {
    mutations: [],
    queries: [
      {
        queryKey: ['reminders', userId, 'pending'],
        queryHash: JSON.stringify(['reminders', userId, 'pending']),
        state: { data: [{ id: `de-${userId}` }], dataUpdateCount: 1, dataUpdatedAt: Date.now(), error: null, errorUpdateCount: 0, errorUpdatedAt: 0, fetchFailureCount: 0, fetchFailureReason: null, fetchMeta: null, isInvalidated: false, status: 'success', fetchStatus: 'idle' },
      },
    ],
  },
});

describe('PersistedProvider', () => {
  it('ao entrar, restaura o cache do usuário; ao sair, apaga o IndexedDB e o cache em memória', async () => {
    server.use(
      mswHttp.get('/api/me', () => HttpResponse.json(ana)),
      mswHttp.post('/api/auth/logout', () => new HttpResponse(null, { status: 204 })),
    );
    await set('lembra-cache:u1', persistedFor('u1'));
    await set('lembra-cache:u2', persistedFor('u2'));
    render(
      <Providers>
        <Probe />
      </Providers>,
    );
    expect(await screen.findByText('cache: de-u1')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'sair' }));
    await waitFor(() => expect(screen.getByText('sessão: anonymous')).toBeInTheDocument());
    expect(screen.getByText('cache: vazio')).toBeInTheDocument();
    expect((await keys()).filter((key) => String(key).startsWith('lembra-cache:'))).toEqual([]);
  });
});
