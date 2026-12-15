import type { ReactNode } from 'react';

type IProviders = { readonly children: ReactNode };

// Os providers (layout, QueryClient, sessão, cache persistido) entram nas tarefas seguintes.
export default function Providers({ children }: IProviders) {
  return <>{children}</>;
}
