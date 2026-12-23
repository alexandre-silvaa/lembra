import { createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import config from '@/shared/config';
import { handleNotificationClick, handlePush } from './sw/handlers';
import type { INotificationData } from './sw/types';

// Só o que o SW usa do escopo global; evita misturar as libs DOM e WebWorker no mesmo projeto.
type IWaitUntil = { waitUntil(promise: Promise<unknown>): void };
type IScope = {
  __WB_MANIFEST: { url: string; revision: string | null }[];
  location: Location;
  registration: { showNotification(title: string, options?: NotificationOptions): Promise<void> };
  clients: {
    matchAll(options: { type: 'window'; includeUncontrolled: boolean }): Promise<{ url: string; focus(): Promise<unknown>; navigate?(url: string): Promise<unknown>; postMessage(message: unknown): void }[]>;
    openWindow(url: string): Promise<unknown>;
  };
  skipWaiting(): Promise<void>;
  addEventListener(type: 'push', listener: (event: IWaitUntil & { data: { json(): unknown } | null }) => void): void;
  addEventListener(
    type: 'notificationclick',
    listener: (event: IWaitUntil & { action: string; notification: { data: INotificationData | null; close(): void } }) => void,
  ): void;
  addEventListener(type: 'message', listener: (event: { data: unknown }) => void): void;
};
const sw = self as unknown as IScope;

// App shell: tudo que o build gerou. A API (/api/*) nunca é cacheada, vai direto à rede.
// O Workbox procura o texto literal self.__WB_MANIFEST para injetar a lista de arquivos.
precacheAndRoute((self as unknown as IScope).__WB_MANIFEST);
registerRoute(new NavigationRoute(createHandlerBoundToURL('/index.html'), { denylist: [/^\/api\//] }));

const show = (title: string, options: NotificationOptions) => sw.registration.showNotification(title, options);

async function announce(): Promise<void> {
  const windows = await sw.clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const client of windows) client.postMessage({ type: 'REMINDERS_CHANGED' });
}

/** Só abre caminhos da própria origem; qualquer outra URL é ignorada. */
async function focusOrOpen(url: string): Promise<void> {
  const target = new URL(url, sw.location.origin);
  if (target.origin !== sw.location.origin) return;
  const windows = await sw.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const open = windows.find((client) => new URL(client.url).origin === sw.location.origin);
  if (open) {
    await open.focus();
    return;
  }
  await sw.clients.openWindow(target.href);
}

sw.addEventListener('push', (event) => {
  let data: unknown = null;
  try {
    data = event.data?.json();
  } catch {
    // payload que não é JSON: handlePush descarta
  }
  event.waitUntil(handlePush(data, { show, announce }));
});

sw.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    handleNotificationClick(
      { action: event.action, data: event.notification.data },
      { fetch: (input, init) => fetch(input, init), apiBase: config.API.BASE_URL, focusOrOpen, show, announce },
    ),
  );
});

// O app avisa quando o usuário aceita atualizar; só então a nova versão assume.
sw.addEventListener('message', (event) => {
  if ((event.data as { type?: string } | null)?.type === 'SKIP_WAITING') void sw.skipWaiting();
});
