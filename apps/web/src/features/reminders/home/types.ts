export type IReminderView = {
  readonly id: string;
  readonly timezone: string;
  readonly time: string;
  readonly title: string;
  readonly relative?: string;
  readonly repeats: boolean;
  readonly state: 'pending' | 'overdue' | 'sent' | 'snoozed';
  /** "Atrasado", "Avisado" ou "Adiado até 10:40"; vazio quando está tudo normal. */
  readonly badge?: string;
};

export type IReminderGroupView = { readonly label: string; readonly rows: readonly IReminderView[] };

export type IHomePresentation = {
  readonly next: IReminderView | null;
  readonly groups: readonly IReminderGroupView[];
  readonly loading: boolean;
  readonly error: boolean;
  readonly online: boolean;
  /** Ids com o nó sendo desatado (animação antes de sair da lista). */
  readonly untying: ReadonlySet<string>;
  readonly onComplete: (id: string) => void;
  /** Lembrete cuja folha de adiar está aberta, ou null. */
  readonly snoozing: { readonly id: string; readonly timezone: string } | null;
  readonly onSnooze: (id: string) => void;
  readonly onPickSnooze: (minutes: number) => void;
  readonly onCloseSnooze: () => void;
  readonly onOpen: (id: string) => void;
  readonly onCreate: () => void;
  readonly onRetry: () => void;
};
