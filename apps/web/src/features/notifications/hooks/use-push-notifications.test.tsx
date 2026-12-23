import { act, renderHook, waitFor } from '@testing-library/react';
import { http as mswHttp, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { server } from '@/test/server';
import { createWrapper } from '@/test/wrapper';
import { fakeSubscription, installPushEnvironment, IPHONE_UA } from '@/test/push-fakes';
import { usePushNotifications } from './use-push-notifications';

const env = vi.hoisted(() => ({ registration: null as unknown, timeout: false }));
vi.mock('../utils/registration', () => ({
  getRegistration: async () => {
    if (env.timeout) throw new Error('Service worker não respondeu.');
    return env.registration;
  },
  existingRegistration: async () => env.registration,
}));

beforeEach(() => {
  server.use(mswHttp.get('/api/push/vapid-public-key', () => HttpResponse.json({ publicKey: 'AQID' })));
});
afterEach(() => {
  env.timeout = false;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const setup = (options: Parameters<typeof installPushEnvironment>[0] = {}) => {
  const fakes = installPushEnvironment(options);
  env.registration = fakes.registration;
  const { wrapper, notify } = createWrapper();
  const view = renderHook(() => usePushNotifications(), { wrapper });
  return { ...fakes, ...view, notify };
};

describe('status', () => {
  it('iPhone fora da tela de início é needs-install e nunca pede permissão', async () => {
    const { result, requestPermission } = setup({ ua: IPHONE_UA, standalone: false }); // Notification existe: só a regra do app impede o pedido
    expect(result.current.status).toBe('needs-install');
    await act(() => result.current.enable()); // mesmo que alguém chame, não pede
    expect(requestPermission).not.toHaveBeenCalled();
  });

  it('sem suporte é unsupported', () => {
    expect(setup({ supported: false }).result.current.status).toBe('unsupported');
  });

  it('permissão negada é denied', () => {
    expect(setup({ permission: 'denied' }).result.current.status).toBe('denied');
  });

  it('com assinatura existente vira subscribed; sem ela, ready', async () => {
    const withSub = setup({ existing: fakeSubscription() });
    await waitFor(() => expect(withSub.result.current.status).toBe('subscribed'));
    withSub.unmount();
    const without = setup({});
    await waitFor(() => expect(without.getSubscription).toHaveBeenCalled());
    expect(without.result.current.status).toBe('ready');
  });

  it('o hook nunca pede permissão sozinho (montagem não chama requestPermission)', async () => {
    const { requestPermission, getSubscription } = setup({ ua: IPHONE_UA, standalone: true });
    await waitFor(() => expect(getSubscription).toHaveBeenCalled());
    expect(requestPermission).not.toHaveBeenCalled();
  });
});

describe('enable', () => {
  it('service worker que não fica pronto: avisa e o botão volta a ficar disponível', async () => {
    const { result, notify } = setup({});
    env.timeout = true;
    await act(() => result.current.enable());
    expect(notify).toHaveBeenCalledWith({ kind: 'error', message: 'Não foi possível ativar. Tente de novo.' });
    expect(result.current).toMatchObject({ status: 'ready', busy: false });
  });

  it('iPhone instalado: pede permissão uma vez, assina com a chave convertida e envia endpoint e keys', async () => {
    const created = fakeSubscription('https://push.exemplo.com/novo');
    let body: unknown;
    server.use(
      mswHttp.post('/api/push/subscriptions', async ({ request }) => {
        body = await request.json();
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { result, requestPermission, subscribe } = setup({ ua: IPHONE_UA, standalone: true, created });
    await act(() => result.current.enable());
    expect(requestPermission).toHaveBeenCalledOnce();
    const options = subscribe.mock.calls[0]![0];
    expect(options.userVisibleOnly).toBe(true);
    expect(Array.from(options.applicationServerKey)).toEqual([1, 2, 3]);
    expect(body).toEqual({ endpoint: 'https://push.exemplo.com/novo', keys: { p256dh: 'p256dh-key', auth: 'auth-key' } });
    await waitFor(() => expect(result.current.status).toBe('subscribed'));
  });

  it('permissão negada vira denied e não assina', async () => {
    const { result, subscribe } = setup({ grant: 'denied' });
    await act(() => result.current.enable());
    expect(result.current.status).toBe('denied');
    expect(subscribe).not.toHaveBeenCalled();
  });

  it('falha da API desfaz a assinatura local e avisa', async () => {
    const created = fakeSubscription('https://push.exemplo.com/novo');
    server.use(mswHttp.post('/api/push/subscriptions', () => new HttpResponse(null, { status: 500 })));
    const { result, notify } = setup({ created });
    await act(() => result.current.enable());
    expect(created.unsubscribe).toHaveBeenCalledOnce();
    expect(notify).toHaveBeenCalledWith({ kind: 'error', message: 'Não foi possível ativar. Tente de novo.' });
    expect(result.current.status).not.toBe('subscribed');
  });
});

describe('disable e logout', () => {
  it('disable chama DELETE na API e unsubscribe no navegador', async () => {
    const existing = fakeSubscription('https://push.exemplo.com/ep1');
    let deleted: unknown;
    server.use(
      mswHttp.delete('/api/push/subscriptions', async ({ request }) => {
        deleted = await request.json();
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { result } = setup({ existing });
    await waitFor(() => expect(result.current.status).toBe('subscribed'));
    await act(() => result.current.disable());
    expect(deleted).toEqual({ endpoint: 'https://push.exemplo.com/ep1' });
    expect(existing.unsubscribe).toHaveBeenCalledOnce();
    expect(result.current.status).toBe('ready');
  });
});
