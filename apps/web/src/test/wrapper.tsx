import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { createQueryClient } from '@/app/query-client';
import { LayoutContext } from '@/shared/context/layout/layout-context';
import { SessionContext } from '@/features/auth/session/session-context';
import type { ISession } from '@/features/auth/session/types';

type Options = { userId?: string; client?: QueryClient };

/** Wrapper de hooks: QueryClient real (mesmo tratamento de erro do app) e uma sessão fixa. */
export function createWrapper({ userId = 'u1', client }: Options = {}) {
  const notify = vi.fn();
  const queryClient = client ?? createQueryClient(notify);
  const session: ISession = {
    status: 'authenticated',
    user: { id: userId, email: `${userId}@exemplo.com`, timezone: 'America/Sao_Paulo' },
    login: async () => undefined,
    register: async () => undefined,
    logout: async () => undefined,
  };
  const layout = { loading: false, toasts: [], setLoading: () => undefined, notify, dismiss: () => undefined };
  const wrapper = ({ children }: { children: ReactNode }) => (
    <LayoutContext value={layout}>
      <QueryClientProvider client={queryClient}>
        <SessionContext value={session}>{children}</SessionContext>
      </QueryClientProvider>
    </LayoutContext>
  );
  return { wrapper, queryClient, notify };
}
