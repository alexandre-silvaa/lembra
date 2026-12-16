import type { IRecurrenceFreq } from '@/shared/@types/api';

export type IRecurrenceChoice = 'none' | IRecurrenceFreq;

export const RECURRENCE_OPTIONS: readonly { value: IRecurrenceChoice; label: string }[] = [
  { value: 'none', label: 'Não repete' },
  { value: 'daily', label: 'Todo dia' },
  { value: 'weekly', label: 'Toda semana' },
  { value: 'monthly', label: 'Todo mês' },
];

export const toRecurrenceBody = (choice: IRecurrenceChoice): { freq: IRecurrenceFreq } | null =>
  choice === 'none' ? null : { freq: choice };
