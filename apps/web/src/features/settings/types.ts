import type { IPushStatus } from '@/features/notifications';

export type ISettingsPresentation = {
  readonly email: string;
  readonly notifications: {
    readonly status: IPushStatus;
    readonly busy: boolean;
    readonly onEnable: () => void;
    readonly onDisable: () => void;
  };
  readonly install: {
    /** installed: já na tela de início; ios: guia manual; prompt: botão do navegador; none: nada a oferecer. */
    readonly mode: 'installed' | 'ios' | 'prompt' | 'none';
    readonly onInstall: () => void;
  };
  readonly loggingOut: boolean;
  readonly onLogout: () => void;
  readonly onBack: () => void;
};
