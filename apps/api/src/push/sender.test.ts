import { describe, expect, it } from 'vitest';
import { WebPushError } from 'web-push';
import { createWebPushSender, type WebPushClient } from './sender.js';

const vapid = { publicKey: 'pub', privateKey: 'priv', subject: 'mailto:contato@exemplo.com' };
const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', p256dh: 'p256', auth: 'auth' };
const payload = {
  reminderId: '11111111-1111-4111-8111-111111111111',
  title: 'Dentista 🦷',
  body: 'Agora, às 14:30',
  tag: 'r1',
  actionToken: 'token-de-acao-de-teste',
  actions: [
    { action: 'snooze' as const, title: 'Adiar 10 min' },
    { action: 'complete' as const, title: 'Concluir' },
  ],
};

type Call = { subscription: unknown; body: string; options: Record<string, unknown> };

function clientThat(outcome: () => Promise<unknown>, calls: Call[] = []): WebPushClient {
  return {
    async sendNotification(subscription, body, options) {
      calls.push({ subscription, body: body as string, options: options as Record<string, unknown> });
      return outcome();
    },
  };
}

const failing = (statusCode: number) => () =>
  Promise.reject(new WebPushError('falhou', statusCode, {}, 'corpo', sub.endpoint));

describe('createWebPushSender', () => {
  it('201 do serviço de push vira ok', async () => {
    const sender = createWebPushSender(vapid, clientThat(async () => ({ statusCode: 201 })));
    expect(await sender.send(sub, payload)).toBe('ok');
  });

  it('404 e 410 viram gone (a assinatura morreu)', async () => {
    for (const status of [404, 410]) {
      const sender = createWebPushSender(vapid, clientThat(failing(status)));
      expect(await sender.send(sub, payload)).toBe('gone');
    }
  });

  it('429, 5xx e erro de rede viram retry', async () => {
    for (const status of [429, 500, 502, 503]) {
      const sender = createWebPushSender(vapid, clientThat(failing(status)));
      expect(await sender.send(sub, payload)).toBe('retry');
    }
    const network = createWebPushSender(vapid, clientThat(() => Promise.reject(new Error('ECONNRESET'))));
    expect(await network.send(sub, payload)).toBe('retry');
  });

  it('outros erros 4xx (VAPID recusado, payload grande) também viram retry, nunca gone', async () => {
    for (const status of [400, 401, 403, 413]) {
      const sender = createWebPushSender(vapid, clientThat(failing(status)));
      expect(await sender.send(sub, payload)).toBe('retry');
    }
  });

  it('nunca lança, mesmo com um erro que não é Error', async () => {
    const sender = createWebPushSender(vapid, clientThat(() => Promise.reject('texto solto')));
    expect(await sender.send(sub, payload)).toBe('retry');
  });

  it('envia a assinatura, o payload em JSON e as chaves VAPID, com urgência alta e TTL de 1 h', async () => {
    const calls: Call[] = [];
    const sender = createWebPushSender(vapid, clientThat(async () => ({}), calls));
    await sender.send(sub, payload);

    expect(calls).toHaveLength(1);
    expect(calls[0]!.subscription).toEqual({
      endpoint: sub.endpoint,
      keys: { p256dh: 'p256', auth: 'auth' },
    });
    expect(JSON.parse(calls[0]!.body)).toEqual(payload);
    expect(calls[0]!.options).toMatchObject({
      vapidDetails: { subject: vapid.subject, publicKey: 'pub', privateKey: 'priv' },
      urgency: 'high',
      TTL: 3600,
      timeout: 10_000,
    });
  });

  it('o erro devolvido não carrega o payload nem as chaves (nada para vazar em log)', async () => {
    const sender = createWebPushSender(vapid, clientThat(failing(503)));
    const result = await sender.send(sub, payload);
    expect(result).toBe('retry');
    expect(JSON.stringify(result)).not.toContain('priv');
  });
});
