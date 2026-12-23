import type { Control, UseFormRegister } from 'react-hook-form';
import type { ReminderFormSchema } from './schema';

export type IFormPresentation = {
  readonly values: { readonly timezone: string; readonly recurring: boolean };
  readonly errors: { readonly title?: string; readonly note?: string; readonly when?: string; readonly timezone?: string };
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
