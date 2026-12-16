import { useCallback, useRef } from 'react';

/** Ignora um segundo disparo enquanto o primeiro não terminou (duplo clique em "Salvar"). */
export function useSingleFlight() {
  const flying = useRef(false);
  return useCallback(async (run: () => Promise<void>) => {
    if (flying.current) return;
    flying.current = true;
    try {
      await run();
    } finally {
      flying.current = false;
    }
  }, []);
}
