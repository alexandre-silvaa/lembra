import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { AxiosError } from 'axios';
import type { INotification } from '@/shared/context/layout/layout-context';
import { executeOnServerError } from '@/shared/utils/execute-on-server-error';

declare module '@tanstack/react-query' {
  interface Register {
    mutationMeta: { silent?: boolean };
  }
}

/** QueryClient global: o tratamento de erro e a notificação ficam num lugar só. */
export function createQueryClient(notify: (n: INotification) => void): QueryClient {
  const report = (error: unknown) => {
    // 401 é da sessão: o cliente HTTP já tentou renovar e avisa a feature de auth.
    if (error instanceof AxiosError && error.response?.status === 401) return;
    executeOnServerError(error, (res) => notify({ kind: 'error', message: res.message }));
  };

  return new QueryClient({
    queryCache: new QueryCache({ onError: report }),
    mutationCache: new MutationCache({
      onError: (error, _variables, _context, mutation) => {
        if (mutation.meta?.silent) return; // a tela mostra o erro no próprio campo
        report(error);
      },
    }),
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        retry: (failureCount, error) => {
          if (error instanceof AxiosError && error.response && error.response.status < 500) return false;
          return failureCount < 1;
        },
      },
      // networkMode "always": sem rede a mutation falha logo (e a tela avisa) em vez de ficar pausada para sempre.
      mutations: { retry: false, networkMode: 'always' },
    },
  });
}
