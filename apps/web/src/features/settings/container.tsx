import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSession } from '@/features/auth';
import { isIos, useInstallPrompt, usePushNotifications } from '@/features/notifications';
import SettingsPresentation from './presentation';
import type { ISettingsPresentation } from './types';

export default function SettingsContainer() {
  const navigate = useNavigate();
  const { user, logout } = useSession();
  const push = usePushNotifications();
  const installPrompt = useInstallPrompt();
  const [loggingOut, setLoggingOut] = useState(false);

  const installMode: ISettingsPresentation['install']['mode'] = installPrompt.installed
    ? 'installed'
    : isIos()
      ? 'ios'
      : installPrompt.canInstall
        ? 'prompt'
        : 'none';

  const onLogout = async () => {
    setLoggingOut(true);
    try {
      await logout(); // a sessão vira anônima e a rota protegida leva para /entrar
    } finally {
      setLoggingOut(false);
    }
  };

  return (
    <SettingsPresentation
      email={user?.email ?? ''}
      notifications={{
        status: push.status,
        busy: push.busy,
        onEnable: () => void push.enable(),
        onDisable: () => void push.disable(),
      }}
      install={{ mode: installMode, onInstall: () => void installPrompt.install() }}
      loggingOut={loggingOut}
      onLogout={() => void onLogout()}
      onBack={() => void navigate('/')}
    />
  );
}
