// web-push 4 é ESM com exports nomeados (não há export default).
import * as webpush from 'web-push';
import type { WorkerConfig } from '../config.js';

export type PushSubscriptionInput = { endpoint: string; keys: { p256dh: string; auth: string } };

export type PushPayload = {
  reminderId: string;
  /** Notificações com a mesma tag se substituem no aparelho. */
  tag: string;
  title: string;
  body: string;
  /** Autoriza só adiar e concluir este lembrete, sem cookie (service worker com o app fechado). */
  actionToken: string;
  actions: { action: 'snooze' | 'complete'; title: string }[];
};

export type PushResult = 'ok' | 'gone' | 'retry';

export interface PushSender {
  send(sub: { endpoint: string; p256dh: string; auth: string }, payload: PushPayload): Promise<PushResult>;
}

type SendOptions = {
  vapidDetails: { subject: string; publicKey: string; privateKey: string };
  urgency: 'high';
  TTL: number;
  timeout: number;
};

/** Parte da biblioteca `web-push` que usamos; injetável para simular o serviço de push nos testes. */
export type WebPushClient = {
  sendNotification(
    subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
    payload: string,
    options: SendOptions,
  ): Promise<unknown>;
};

const ONE_HOUR_SECONDS = 3600;
// O envio acontece dentro de uma transação do banco: uma chamada lenta não pode segurar a conexão.
const REQUEST_TIMEOUT_MS = 10_000;

/**
 * 404 e 410 dizem que a assinatura morreu (o usuário desinstalou ou revogou): `gone`.
 * Qualquer outra falha (429, 5xx, erro de rede, recusa de configuração) pode passar: `retry`.
 * Nunca lança e nunca devolve o erro original, que poderia carregar o conteúdo enviado.
 */
export function createWebPushSender(vapid: WorkerConfig['vapid'], client: WebPushClient = webpush): PushSender {
  return {
    async send(sub, payload) {
      try {
        await client.sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          JSON.stringify(payload),
          {
            vapidDetails: { subject: vapid.subject, publicKey: vapid.publicKey, privateKey: vapid.privateKey },
            urgency: 'high',
            TTL: ONE_HOUR_SECONDS,
            timeout: REQUEST_TIMEOUT_MS,
          },
        );
        return 'ok';
      } catch (err) {
        const status = (err as { statusCode?: unknown } | null)?.statusCode;
        return status === 404 || status === 410 ? 'gone' : 'retry';
      }
    },
  };
}
