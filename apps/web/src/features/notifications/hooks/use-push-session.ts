import { useEffect } from 'react';
import { registerLogoutTask, useSession } from '@/features/auth';
import { notificationsApi } from '../api';
import { currentSubscription } from '../utils/subscription';

/**
 * Liga o push à sessão no app inteiro (não só na tela de configurações):
 * - ao sair ou expirar, a assinatura deste aparelho sai do navegador e o endpoint vai para a API remover;
 * - ao entrar, uma assinatura que já existe no navegador é reenviada, e o servidor passa a entregá-la a quem entrou.
 */
export function usePushSession(): void {
  const { status, user } = useSession();
  const userId = status === 'authenticated' ? user?.id : undefined;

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

  useEffect(() => {
    if (!userId) return;
    let active = true;
    void (async () => {
      try {
        const subscription = await currentSubscription();
        if (subscription && active) await notificationsApi.subscribe(subscription.toJSON());
      } catch {
        // sem rede ou servidor fora: tenta de novo na próxima abertura, sem atrapalhar o app
      }
    })();
    return () => {
      active = false;
    };
  }, [userId]);
}
