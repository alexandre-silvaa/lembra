import type { Control, UseFormRegister } from 'react-hook-form';
import type { ReminderFormSchema } from './schema';

export type IFormPresentation = {
  readonly values: Readonly<Pick<ReminderFormSchema, 'timezone' | 'recurrence' | 'windowMode' | 'endMode'>> & {
    /** Intervalo que começa agora: não há horário para escolher. */
    readonly startsNow: boolean;
    readonly recurring: boolean;
  };
  readonly errors: Readonly<
    Partial<Record<'title' | 'note' | 'when' | 'timezone' | 'every' | 'endDays' | 'endDate' | 'windowStart' | 'windowEnd', string>>
  >;
  /** Linhas da prévia, ou null quando não repete ou falta algo válido. */
  readonly preview: readonly string[] | null;
  readonly submitting: boolean;
  readonly editing: boolean;
  /** Carregando o lembrete a editar, ou falha ao carregar. */
  readonly loading: boolean;
  readonly loadError: boolean;
  readonly onSubmit: () => void;
  readonly onCancel: () => void;
  readonly onDelete?: () => void;
  readonly register: UseFormRegister<ReminderFormSchema>;
  readonly control: Control<ReminderFormSchema>;
  readonly titleCount: number;
  readonly noteCount: number;
  readonly zones: readonly { value: string; label: string }[];
  readonly zoneOpen: boolean;
  readonly onToggleZone: () => void;
  readonly confirmingDelete: boolean;
  readonly onConfirmDelete: () => void;
  readonly onCloseDelete: () => void;
};
