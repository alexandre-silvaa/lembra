import { QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { SessionProvider } from '@/features/auth';
import LayoutProvider from '@/shared/context/layout/layout-provider';
import { useLayout } from '@/shared/context/layout/use-layout';
import { createQueryClient } from './query-client';

type IProviders = { readonly children: ReactNode };

function QueryProvider({ children }: IProviders) {
  const { notify } = useLayout();
  const [client] = useState(() => createQueryClient(notify));
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

// O cache persistido (leitura offline) entra na tarefa 9.
export default function Providers({ children }: IProviders) {
  return (
    <LayoutProvider>
      <QueryProvider>
        <SessionProvider>{children}</SessionProvider>
      </QueryProvider>
    </LayoutProvider>
  );
}
