import { useQuery, useQueryClient } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http as mswHttp, HttpResponse } from 'msw';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import Providers from '@/app/providers';
import { emitSessionExpired } from '@/shared/services/session-events';
import { server } from '@/test/server';
import { registerLogoutTask } from './logout-tasks';
import { readSessionSnapshot, saveSessionSnapshot } from './snapshot';
import { useSession } from './use-session';

const ana = { id: 'u1', email: 'ana@exemplo.com', timezone: 'America/Sao_Paulo' };

function Probe() {
  const { status, user, logout } = useSession();
  const client = useQueryClient();
  const { data } = useQuery({ queryKey: ['reminders'], queryFn: async () => [] as number[], enabled: false });
  return (
    <>
      <p>status: {status}</p>
      <p>usuário: {user?.email ?? 'ninguém'}</p>
      <p>cache: {data ? 'cheio' : 'vazio'}</p>
      <button onClick={() => client.setQueryData(['reminders'], [1])}>encher</button>
      <button onClick={() => void logout()}>sair</button>
    </>
  );
}

const setup = () =>
  render(
    <MemoryRouter>
      <Providers>
        <Probe />
      </Providers>
    </MemoryRouter>,
  );

describe('sessão', () => {
  it('com GET /me 200 fica authenticated, com o usuário', async () => {
    server.use(mswHttp.get('/api/me', () => HttpResponse.json(ana)));
    setup();
    expect(await screen.findByText('status: authenticated')).toBeInTheDocument();
    expect(screen.getByText('usuário: ana@exemplo.com')).toBeInTheDocument();
  });

  it('com GET /me 401 fica anonymous, sem aviso de erro', async () => {
    server.use(mswHttp.get('/api/me', () => new HttpResponse(null, { status: 401 })));
    setup();
    expect(await screen.findByText('status: anonymous')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('sessão expirada pelo cliente HTTP leva a anonymous e esvazia o cache', async () => {
    server.use(mswHttp.get('/api/me', () => HttpResponse.json(ana)));
    setup();
    await screen.findByText('status: authenticated');
    await userEvent.click(screen.getByText('encher'));
    expect(screen.getByText('cache: cheio')).toBeInTheDocument();
    act(() => emitSessionExpired());
    expect(await screen.findByText('status: anonymous')).toBeInTheDocument();
    expect(screen.getByText('cache: vazio')).toBeInTheDocument();
  });

  it('logout envia o endpoint da assinatura, roda a limpeza e esvazia o cache', async () => {
    const bodies: unknown[] = [];
    server.use(
      mswHttp.get('/api/me', () => HttpResponse.json(ana)),
      mswHttp.post('/api/auth/logout', async ({ request }) => {
        bodies.push(await request.json());
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const cleanup = vi.fn(async () => undefined);
    const unregister = registerLogoutTask({
      prepare: async () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/abc' }),
      cleanup,
    });
    setup();
    await screen.findByText('status: authenticated');
    await userEvent.click(screen.getByText('encher'));
    await userEvent.click(screen.getByText('sair'));

    expect(await screen.findByText('status: anonymous')).toBeInTheDocument();
    expect(bodies).toEqual([{ endpoint: 'https://fcm.googleapis.com/fcm/send/abc' }]);
    expect(cleanup).toHaveBeenCalledOnce();
    expect(screen.getByText('cache: vazio')).toBeInTheDocument();
    unregister();
  });

  it('mesmo se a API de logout falhar (sem rede), a sessão local termina e a limpeza roda', async () => {
    server.use(
      mswHttp.get('/api/me', () => HttpResponse.json(ana)),
      mswHttp.post('/api/auth/logout', () => HttpResponse.error()),
    );
    const cleanup = vi.fn(async () => undefined);
    const unregister = registerLogoutTask({ cleanup });
    setup();
    await screen.findByText('status: authenticated');
    await userEvent.click(screen.getByText('sair'));
    await waitFor(() => expect(screen.getByText('status: anonymous')).toBeInTheDocument());
    expect(cleanup).toHaveBeenCalledOnce();
    unregister();
  });

  it('sem rede, com a sessão salva neste aparelho, abre offline como o último usuário', async () => {
    await saveSessionSnapshot({ id: 'u1', email: 'ana@exemplo.com', timezone: 'America/Sao_Paulo' });
    server.use(mswHttp.get('/api/me', () => HttpResponse.error()));
    setup();
    expect(await screen.findByText('status: authenticated')).toBeInTheDocument();
  });

  it('sem rede e sem sessão salva, é anônimo', async () => {
    server.use(mswHttp.get('/api/me', () => HttpResponse.error()));
    setup();
    expect(await screen.findByText('status: anonymous')).toBeInTheDocument();
  });

  it('o 401 do /me apaga a sessão salva (não entra offline depois)', async () => {
    await saveSessionSnapshot({ id: 'u1', email: 'ana@exemplo.com', timezone: 'America/Sao_Paulo' });
    server.use(
      mswHttp.get('/api/me', () => new HttpResponse(null, { status: 401 })),
      mswHttp.post('/api/auth/refresh', () => new HttpResponse(null, { status: 401 })),
    );
    setup();
    expect(await screen.findByText('status: anonymous')).toBeInTheDocument();
    expect(await readSessionSnapshot()).toBeNull();
  });

  it('sair sem rede: no próximo boot o logout é refeito ANTES do /me, e o aparelho não volta logado', async () => {
    const order: string[] = [];
    server.use(
      mswHttp.get('/api/me', () => HttpResponse.json(ana)),
      mswHttp.post('/api/auth/logout', () => HttpResponse.error()),
    );
    const first = setup();
    await screen.findByText('status: authenticated');
    await userEvent.click(screen.getByText('sair'));
    expect(await screen.findByText('status: anonymous')).toBeInTheDocument(); // saiu localmente
    first.unmount();

    // a rede volta: o cookie ainda vale no servidor, então o app precisa encerrá-lo antes de qualquer outra coisa
    server.use(
      mswHttp.post('/api/auth/logout', () => {
        order.push('logout');
        return new HttpResponse(null, { status: 204 });
      }),
      mswHttp.get('/api/me', () => {
        order.push('me');
        return HttpResponse.json(ana);
      }),
    );
    setup();
    expect(await screen.findByText('status: anonymous')).toBeInTheDocument();
    expect(order).toEqual(['logout']);
  });

  it('sessão expirada também desfaz o que o aparelho guardou do usuário (prepare roda)', async () => {
    server.use(mswHttp.get('/api/me', () => HttpResponse.json(ana)));
    const prepare = vi.fn(async () => undefined);
    const unregister = registerLogoutTask({ prepare });
    setup();
    await screen.findByText('status: authenticated');
    act(() => emitSessionExpired());
    expect(await screen.findByText('status: anonymous')).toBeInTheDocument();
    expect(prepare).toHaveBeenCalled();
    unregister();
  });
});
