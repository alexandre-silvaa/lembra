import { useCallback, useEffect, useState } from 'react';
import { isStandalone } from '../utils/platform';

type IBeforeInstallPromptEvent = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> };

/** Instalação no Android e no desktop (no iPhone o guia manual faz esse papel). */
export function useInstallPrompt() {
  const [event, setEvent] = useState<IBeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(isStandalone);

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault(); // guarda para mostrar quando o usuário tocar em Instalar
      setEvent(e as IBeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setEvent(null);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const install = useCallback(async () => {
    if (!event) return;
    await event.prompt();
    await event.userChoice;
    setEvent(null); // o evento só vale uma vez
  }, [event]);

  return { canInstall: event !== null && !installed, install, installed };
}
