import type { IDayView } from '../hooks/use-day-view';
import type { IPeriod } from '../utils/periods';

export type IReminderView = {
  readonly id: string;
  readonly timezone: string;
  readonly time: string;
  /** Instante do aviso em ms (muda ao adiar): é a posição na régua. */
  readonly at: number;
  readonly title: string;
  /** Quanto falta; só no próximo a vencer. */
  readonly relative?: string;
  /** "A cada 6 horas, até 30/12"; ausente se não repete. */
  readonly repeats?: string;
  readonly state: 'pending' | 'overdue' | 'sent' | 'snoozed';
  /** "Atrasado há 2 horas", "Avisado" ou "Adiado até 10:40"; vazio quando está tudo normal. */
  readonly badge?: string;
};

export type IReminderGroupView = { readonly label: string; readonly rows: readonly IReminderView[] };

export type IPeriodView = {
  readonly id: IPeriod;
  readonly label: string;
  readonly rows: readonly IReminderView[];
  readonly current: boolean;
  readonly past: boolean;
};

export type IHomePresentation = {
  readonly view: IDayView;
  readonly onChangeView: (view: IDayView) => void;
  /** Bloco de cima: atrasados e avisados (na visão de períodos, só os de dias anteriores). */
  readonly attention: readonly IReminderView[];
  readonly today: readonly IReminderView[];
  readonly periods: readonly IPeriodView[];
  readonly later: readonly IReminderGroupView[];
  readonly now: Date;
  readonly nowLabel: string;
  readonly timezone: string;
  readonly loading: boolean;
  readonly error: boolean;
  readonly online: boolean;
  /** Ids com o círculo marcado (animação antes de sair da lista). */
  readonly completing: ReadonlySet<string>;
  /** Toque no círculo: pede confirmação. */
  readonly onComplete: (id: string) => void;
  /** Lembrete à espera da confirmação de concluir, ou null. `continues`: a repetição ainda tem avisos depois deste. */
  readonly confirming: { readonly title: string; readonly continues: boolean } | null;
  readonly onConfirmComplete: () => void;
  readonly onCancelComplete: () => void;
  /** Lembrete cuja folha de adiar está aberta, ou null. */
  readonly snoozing: { readonly id: string; readonly timezone: string } | null;
  readonly onSnooze: (id: string) => void;
  readonly onPickSnooze: (minutes: number) => void;
  readonly onCloseSnooze: () => void;
  readonly onOpen: (id: string) => void;
  readonly onCreate: () => void;
  readonly onRetry: () => void;
};
