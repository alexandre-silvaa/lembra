import { vi } from 'vitest';

export type IFakeSubscription = {
  endpoint: string;
  /** true depois de unsubscribe(): o navegador deixa de devolvê-la em getSubscription(). */
  gone: boolean;
  unsubscribe: ReturnType<typeof vi.fn>;
  toJSON: () => { endpoint: string; keys: { p256dh: string; auth: string } };
};

export const fakeSubscription = (endpoint = 'https://push.exemplo.com/ep1'): IFakeSubscription => {
  const subscription: IFakeSubscription = {
    endpoint,
    gone: false,
    unsubscribe: vi.fn(async () => {
      subscription.gone = true;
      return true;
    }),
    toJSON: () => ({ endpoint, keys: { p256dh: 'p256dh-key', auth: 'auth-key' } }),
  };
  return subscription;
};

type IEnv = {
  ua?: string;
  standalone?: boolean;
  permission?: NotificationPermission;
  /** Resposta de Notification.requestPermission quando o usuário toca. */
  grant?: NotificationPermission;
  existing?: IFakeSubscription | null;
  created?: IFakeSubscription;
  supported?: boolean;
};

/** Simula navegador, permissão e pushManager (o jsdom não tem service worker nem push). */
export function installPushEnvironment(env: IEnv = {}) {
  const requestPermission = vi.fn(async () => env.grant ?? 'granted');
  const subscribe = vi.fn<(options: { userVisibleOnly: boolean; applicationServerKey: Uint8Array }) => Promise<IFakeSubscription>>(
    async () => env.created ?? fakeSubscription('https://push.exemplo.com/novo'),
  );
  const getSubscription = vi.fn(async () => (env.existing && !env.existing.gone ? env.existing : null));

  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
    env.ua ?? 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126 Mobile Safari/537.36',
  );
  Object.defineProperty(navigator, 'standalone', { value: env.standalone ?? false, configurable: true });
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('standalone') ? Boolean(env.standalone) : false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  if (env.supported !== false) {
    vi.stubGlobal('Notification', { permission: env.permission ?? 'default', requestPermission });
    vi.stubGlobal('PushManager', class {});
    Object.defineProperty(navigator, 'serviceWorker', { value: new EventTarget(), configurable: true });
  } else {
    vi.stubGlobal('Notification', undefined);
    vi.stubGlobal('PushManager', undefined);
    Reflect.deleteProperty(navigator, 'serviceWorker');
  }
  const registration = { pushManager: { getSubscription, subscribe } };
  return { requestPermission, subscribe, getSubscription, registration };
}

export const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';
