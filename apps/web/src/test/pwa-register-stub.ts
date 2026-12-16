// Nos testes não há plugin PWA: este módulo faz o papel de `virtual:pwa-register/react`.
import { useState } from 'react';

export const pwaState = { needRefresh: false, update: (): unknown => undefined };

export function useRegisterSW() {
  const [needRefresh, setNeedRefresh] = useState(pwaState.needRefresh);
  return {
    needRefresh: [needRefresh, setNeedRefresh] as const,
    offlineReady: [false, () => undefined] as const,
    updateServiceWorker: async (reload?: boolean) => {
      pwaState.update();
      void reload;
    },
  };
}
