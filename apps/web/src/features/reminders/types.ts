import type { IRecurrenceFreq } from '@/shared/@types/api';

export type IEndInput = { type: 'days'; days: number } | { type: 'date'; date: string };

/** `end` ausente no PATCH mantém o término atual; null tira o término. */
export type IRecurrenceInput =
  | { freq: IRecurrenceFreq; end?: IEndInput | null }
  | { freq: 'interval'; everyMinutes: number; window?: { start: string; end: string }; end?: IEndInput | null };

export type ICreateReminder = {
  title: string;
  note?: string | null;
  dueAt: string;
  timezone: string;
  recurrence?: IRecurrenceInput | null;
};

export type IListParams = { status: 'pending' | 'history'; cursor?: string; limit?: number };
