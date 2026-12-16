import type { IRecurrenceFreq } from '@/shared/@types/api';

export type ICreateReminder = {
  title: string;
  note?: string | null;
  dueAt: string;
  timezone: string;
  recurrence?: { freq: IRecurrenceFreq } | null;
};

export type IListParams = { status: 'pending' | 'history'; cursor?: string; limit?: number };
