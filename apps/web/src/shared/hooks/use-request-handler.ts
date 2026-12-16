import { useCallback } from 'react';
import { useLayout } from '@/shared/context/layout/use-layout';
import { executeOnServerError } from '@/shared/utils/execute-on-server-error';

export type IRequestHandlers = {
  onRequest?: () => Promise<void>;
  onError?: (error: unknown) => Promise<void>;
  onFinish?: () => Promise<void>;
  setCustomLoader?: (state: boolean) => void;
  showErrorMessage?: boolean;
};

/** Toda request da tela passa por aqui: loading, erro e notificação num lugar só (manual, 8.7). */
export function useRequestHandler() {
  const { setLoading, notify } = useLayout();

  const performRequestWithHandlers = useCallback(
    async ({ onRequest, onError, onFinish, setCustomLoader, showErrorMessage = true }: IRequestHandlers) => {
      const setLoader = setCustomLoader ?? setLoading;
      setLoader(true);
      try {
        await onRequest?.();
      } catch (error) {
        if (showErrorMessage) {
          executeOnServerError(error, (res) => notify({ kind: 'error', message: res.message }));
        }
        await onError?.(error);
      } finally {
        setLoader(false);
        await onFinish?.();
      }
    },
    [setLoading, notify],
  );

  return { performRequestWithHandlers };
}
