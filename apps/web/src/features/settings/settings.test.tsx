import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http as mswHttp, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeSubscription, installPushEnvironment, IPHONE_UA } from '@/test/push-fakes';
import { renderRoute } from '@/test/render';
import { server } from '@/test/server';

const env = vi.hoisted(() => ({ registration: null as unknown }));
vi.mock('@/features/notifications/utils/registration', () => ({ getRegistration: async () => env.registration, existingRegistration: async () => env.registration }));

const ana = { id: 'u1', email: 'ana@exemplo.com', timezone: 'America/Sao_Paulo' };

beforeEach(() => {
  server.use(mswHttp.get('/api/me', () => HttpResponse.json(ana)));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const open = (options: Parameters<typeof installPushEnvironment>[0] = {}) => {
  const fakes = installPushEnvironment(options);
  env.registration = fakes.registration;
  return { ...fakes, ...renderRoute('/configuracoes') };
};

describe('configurações', () => {
  it('mostra o e-mail da conta', async () => {
    open();
    expect(await screen.findByText('ana@exemplo.com')).toBeInTheDocument();
  });

  it('iPhone fora da tela de início: guia numerado com os 3 passos, sem botão de ativar e sem pedir permissão', async () => {
    const { requestPermission } = open({ ua: IPHONE_UA, standalone: false, supported: false });
    const steps = await screen.findByRole('list', { name: 'Instalar no iPhone' });
    expect(within(steps).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Toque em Compartilhar.',
      'Toque em Adicionar à Tela de Início.',
      'Abra o lembra pelo ícone e ative as notificações.',
    ]);
    expect(screen.queryByRole('button', { name: 'Ativar notificações' })).not.toBeInTheDocument();
    expect(requestPermission).not.toHaveBeenCalled();
  });

  it('pronto: Ativar notificações pede a permissão e passa a oferecer Desativar', async () => {
    server.use(
      mswHttp.get('/api/push/vapid-public-key', () => HttpResponse.json({ publicKey: 'AQID' })),
      mswHttp.post('/api/push/subscriptions', () => new HttpResponse(null, { status: 204 })),
    );
    const { requestPermission } = open({});
    await userEvent.click(await screen.findByRole('button', { name: 'Ativar notificações' }));
    expect(requestPermission).toHaveBeenCalledOnce();
    expect(await screen.findByRole('button', { name: 'Desativar' })).toBeInTheDocument();
  });

  it('permissão negada mostra como reativar', async () => {
    open({ permission: 'denied' });
    expect(
      await screen.findByText('As notificações estão bloqueadas. Reative nas configurações do navegador para este site.'),
    ).toBeInTheDocument();
  });

  it('sem suporte avisa que o navegador não recebe notificações', async () => {
    open({ supported: false });
    expect(await screen.findByText('Este navegador não recebe notificações.')).toBeInTheDocument();
  });

  it('já instalado mostra que o lembra está instalado', async () => {
    open({ standalone: true });
    expect(await screen.findByText('O lembra está instalado.')).toBeInTheDocument();
  });

  it('Sair envia o endpoint da assinatura atual, remove a assinatura local e volta para /entrar', async () => {
    const existing = fakeSubscription('https://push.exemplo.com/ep1');
    let body: unknown;
    server.use(
      mswHttp.post('/api/auth/logout', async ({ request }) => {
        body = await request.json();
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { router } = open({ existing });
    await screen.findByRole('button', { name: 'Desativar' });
    await userEvent.click(screen.getByRole('button', { name: 'Sair' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/entrar'));
    expect(body).toEqual({ endpoint: 'https://push.exemplo.com/ep1' });
    expect(existing.unsubscribe).toHaveBeenCalledOnce();
  });
});
