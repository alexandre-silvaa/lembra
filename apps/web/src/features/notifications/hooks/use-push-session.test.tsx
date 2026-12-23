import { renderHook, waitFor } from '@testing-library/react';
import { http as mswHttp, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runLogoutPrepare } from '@/features/auth/session/logout-tasks';
import { fakeSubscription, installPushEnvironment } from '@/test/push-fakes';
import { server } from '@/test/server';
import { createWrapper } from '@/test/wrapper';
import { usePushSession } from './use-push-session';

const env = vi.hoisted(() => ({ registration: null as unknown }));
vi.mock('../utils/registration', () => ({ getRegistration: async () => env.registration, existingRegistration: async () => env.registration }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const mount = (options: Parameters<typeof installPushEnvironment>[0] = {}) => {
  const fakes = installPushEnvironment(options);
  env.registration = fakes.registration;
  return renderHook(() => usePushSession(), { wrapper: createWrapper().wrapper });
};

describe('usePushSession (fica no app inteiro, não só nas configurações)', () => {
  it('ao autenticar com uma assinatura já no navegador, reenvia ao servidor: o aparelho passa a ser de quem entrou', async () => {
    const posted: unknown[] = [];
    server.use(
      mswHttp.post('/api/push/subscriptions', async ({ request }) => {
        posted.push(await request.json());
        return new HttpResponse(null, { status: 204 });
      }),
    );
    mount({ existing: fakeSubscription('https://push.exemplo.com/ep1') });
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toEqual({ endpoint: 'https://push.exemplo.com/ep1', keys: { p256dh: 'p256dh-key', auth: 'auth-key' } });
  });

  it('sem assinatura no navegador não envia nada', async () => {
    let calls = 0;
    server.use(mswHttp.post('/api/push/subscriptions', () => (calls++, new HttpResponse(null, { status: 204 }))));
    const { result } = mount({});
    await waitFor(() => expect(result.current).toBeUndefined());
    expect(calls).toBe(0);
  });

  it('falha do servidor ao reenviar é silenciosa (não atrapalha a abertura)', async () => {
    server.use(mswHttp.post('/api/push/subscriptions', () => new HttpResponse(null, { status: 500 })));
    mount({ existing: fakeSubscription() });
    await new Promise((resolve) => setTimeout(resolve, 100));
  });

  it('registra a tarefa de logout: cancela a assinatura local e entrega o endpoint', async () => {
    const existing = fakeSubscription('https://push.exemplo.com/ep1');
    server.use(mswHttp.post('/api/push/subscriptions', () => new HttpResponse(null, { status: 204 })));
    mount({ existing });
    expect(await runLogoutPrepare()).toBe('https://push.exemplo.com/ep1');
    expect(existing.unsubscribe).toHaveBeenCalledOnce();
  });
});
