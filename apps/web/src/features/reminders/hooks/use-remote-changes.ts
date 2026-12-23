import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useSession } from '@/features/auth';
import { remindersKeys } from './keys';

/** O worker envia o push antes de gravar o resultado: a segunda busca pega o que a primeira perdeu. */
const SETTLE_MS = 3_000;

/** Atualiza a aba aberta quando o service worker recebe um aviso ou conclui uma ação da notificação. */
export function useRemoteChanges(): void {
  const client = useQueryClient();
  const { status, user } = useSession();
  const userId = status === 'authenticated' ? user?.id : undefined;

  useEffect(() => {
    if (!userId || !('serviceWorker' in navigator)) return;
    const container = navigator.serviceWorker;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => void client.invalidateQueries({ queryKey: remindersKeys.all(userId) });
    const onMessage = (event: MessageEvent) => {
      if ((event.data as { type?: string } | null)?.type !== 'REMINDERS_CHANGED') return;
      refresh();
      clearTimeout(timer);
      timer = setTimeout(refresh, SETTLE_MS);
    };
    container.addEventListener('message', onMessage);
    return () => {
      clearTimeout(timer);
      container.removeEventListener('message', onMessage);
    };
  }, [client, userId]);
}
