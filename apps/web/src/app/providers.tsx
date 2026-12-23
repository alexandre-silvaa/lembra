import { QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { SessionProvider } from '@/features/auth';
import { PushSession } from '@/features/notifications';
import { RemoteChanges } from '@/features/reminders';
import LayoutProvider from '@/shared/context/layout/layout-provider';
import { useLayout } from '@/shared/context/layout/use-layout';
import PersistedProvider from './persistence/persisted-provider';
import { createQueryClient } from './query-client';

type IProviders = { readonly children: ReactNode };

function QueryProvider({ children }: IProviders) {
  const { notify } = useLayout();
  const [client] = useState(() => createQueryClient(notify));
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

// A leitura offline vem do PersistedProvider, abaixo da sessão (a chave do cache é por usuário).
export default function Providers({ children }: IProviders) {
  return (
    <LayoutProvider>
      <QueryProvider>
        <SessionProvider>
          <PersistedProvider>
            <PushSession />
            <RemoteChanges />
            {children}
          </PersistedProvider>
        </SessionProvider>
      </QueryProvider>
    </LayoutProvider>
  );
}
