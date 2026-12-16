import { persistQueryClient } from '@tanstack/react-query-persist-client';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, type ReactNode } from 'react';
import { registerLogoutTask, useSession } from '@/features/auth';
import { clearPersistedCache, createPersistOptions } from './persister';

type IPersistedProvider = { readonly children: ReactNode };

/**
 * Leitura offline: restaura e grava o cache de lembretes do usuário da sessão.
 * Fica abaixo do SessionProvider porque a chave do cache depende de quem entrou.
 */
export default function PersistedProvider({ children }: IPersistedProvider) {
  const client = useQueryClient();
  const { status, user } = useSession();
  const userId = status === 'authenticated' ? user?.id : undefined;

  useEffect(() => registerLogoutTask({ cleanup: clearPersistedCache }), []);

  useEffect(() => {
    if (!userId) return;
    const [unsubscribe] = persistQueryClient({ queryClient: client, ...createPersistOptions(userId) });
    return unsubscribe;
  }, [client, userId]);

  return children;
}
