/** O service worker usa só esta parte da API do navegador (evita misturar as libs DOM e WebWorker). */
export type INotificationData = { reminderId?: string; actionToken?: string };

export type IPushAction = { action: 'snooze' | 'complete'; title: string };

/** `actions` é do service worker; a lib DOM não o declara em NotificationOptions. */
export type IShowOptions = NotificationOptions & { actions?: IPushAction[] };

export type IPushDeps = { show(title: string, options: IShowOptions): Promise<void> };

export type IClickEvent = { action: string; data: INotificationData | null | undefined };

export type IClickDeps = IPushDeps & {
  fetch: typeof fetch;
  apiBase: string;
  /** Só aceita caminhos da própria origem (quem implementa confere). */
  focusOrOpen(url: string): Promise<void>;
};
