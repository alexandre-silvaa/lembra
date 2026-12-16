import { useCallback, useEffect, useState } from 'react';
import { registerLogoutTask } from '@/features/auth';
import { useLayout } from '@/shared/context/layout/use-layout';
import { useRequestHandler } from '@/shared/hooks';
import { notificationsApi } from '../api';
import { isIos, isStandalone, supportsPush } from '../utils/platform';
import { getRegistration } from '../utils/registration';
import { urlBase64ToUint8Array } from '../utils/vapid';

export type IPushStatus = 'unsupported' | 'needs-install' | 'ready' | 'denied' | 'subscribed';

/** O que dá para saber sem perguntar ao navegador pela assinatura. */
function initialStatus(): IPushStatus {
  // No iPhone, push só existe com o app instalado; fora disso o guia de instalação vem antes de tudo.
  if (isIos() && !isStandalone()) return 'needs-install';
  if (!supportsPush()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  return 'ready';
}

const currentSubscription = async () => (await getRegistration())?.pushManager.getSubscription() ?? null;

export function usePushNotifications() {
  const { notify } = useLayout();
  const { performRequestWithHandlers } = useRequestHandler();
  const [status, setStatus] = useState<IPushStatus>(initialStatus);
  const [busy, setBusy] = useState(false);

  // Só lê o estado: nada aqui pede permissão. Quem pede é enable(), chamado por um toque.
  useEffect(() => {
    if (status !== 'ready') return;
    let active = true;
    void currentSubscription().then((subscription) => {
      if (active && subscription) setStatus('subscribed');
    });
    return () => {
      active = false;
    };
  }, [status]);

  // Logout: a assinatura deste aparelho sai do navegador e o endpoint vai para a API remover.
  useEffect(
    () =>
      registerLogoutTask({
        prepare: async () => {
          const subscription = await currentSubscription();
          if (!subscription) return;
          const { endpoint } = subscription;
          await subscription.unsubscribe();
          return { endpoint };
        },
      }),
    [],
  );

  const enable = useCallback(async () => {
    if (status === 'needs-install' || status === 'unsupported' || status === 'denied') return;
    let created: PushSubscription | null = null;
    await performRequestWithHandlers({
      setCustomLoader: setBusy,
      showErrorMessage: false,
      onRequest: async () => {
        const permission = await Notification.requestPermission();
        if (permission !== 'granted') {
          setStatus(permission === 'denied' ? 'denied' : 'ready');
          return;
        }
        const key = await notificationsApi.vapidPublicKey();
        const registration = await getRegistration();
        if (!registration) throw new Error('Sem service worker ativo.');
        created = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(key),
        });
        await notificationsApi.subscribe(created.toJSON());
        setStatus('subscribed');
      },
      onError: async () => {
        await (created as PushSubscription | null)?.unsubscribe(); // não deixa assinatura só no navegador
        notify({ kind: 'error', message: 'Não foi possível ativar. Tente de novo.' });
      },
    });
  }, [status, performRequestWithHandlers, notify]);

  const disable = useCallback(async () => {
    await performRequestWithHandlers({
      setCustomLoader: setBusy,
      onRequest: async () => {
        const subscription = await currentSubscription();
        if (subscription) {
          await notificationsApi.unsubscribe(subscription.endpoint);
          await subscription.unsubscribe();
        }
        setStatus('ready');
      },
    });
  }, [performRequestWithHandlers]);

  const currentEndpoint = useCallback(async () => (await currentSubscription())?.endpoint ?? null, []);

  return { status, busy, enable, disable, currentEndpoint };
}
