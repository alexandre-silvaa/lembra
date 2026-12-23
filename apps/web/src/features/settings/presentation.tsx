import { ChevronLeftIcon } from '@/shared/components/icons';
import AccountSection from './components/account-section';
import InstallSection from './components/install-section';
import NotificationsSection from './components/notifications-section';
import type { ISettingsPresentation } from './types';

export default function SettingsPresentation({ email, notifications, install, loggingOut, onLogout, onBack }: ISettingsPresentation) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col gap-8 px-6 pb-16 pt-6">
      <header className="flex items-center justify-between">
        <h1 className="font-display text-3xl font-bold">Configurações</h1>
        <button type="button" onClick={onBack} className="flex min-h-11 items-center gap-1 font-medium text-primary">
          <ChevronLeftIcon className="size-5" />
          Voltar
        </button>
      </header>
      <NotificationsSection {...notifications} />
      <InstallSection {...install} />
      <AccountSection email={email} loggingOut={loggingOut} onLogout={onLogout} />
    </main>
  );
}
