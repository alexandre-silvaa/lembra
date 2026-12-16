import { http as mswHttp, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { server } from '@/test/server';
import { notificationsApi } from './api';

describe('notificationsApi', () => {
  it('vapidPublicKey lê publicKey da resposta', async () => {
    server.use(mswHttp.get('/api/push/vapid-public-key', () => HttpResponse.json({ publicKey: 'chave-publica' })));
    expect(await notificationsApi.vapidPublicKey()).toBe('chave-publica');
  });

  it('subscribe envia só endpoint e keys; unsubscribe envia o endpoint no DELETE', async () => {
    const seen: string[] = [];
    server.use(
      mswHttp.post('/api/push/subscriptions', async ({ request }) => {
        seen.push(`POST ${await request.text()}`);
        return new HttpResponse(null, { status: 204 });
      }),
      mswHttp.delete('/api/push/subscriptions', async ({ request }) => {
        seen.push(`DELETE ${await request.text()}`);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    await notificationsApi.subscribe({ endpoint: 'https://p/1', keys: { p256dh: 'a', auth: 'b' }, expirationTime: null } as PushSubscriptionJSON);
    await notificationsApi.unsubscribe('https://p/1');
    expect(seen).toEqual([
      'POST {"endpoint":"https://p/1","keys":{"p256dh":"a","auth":"b"}}',
      'DELETE {"endpoint":"https://p/1"}',
    ]);
  });
});
