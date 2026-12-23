export type IReminderStatus = 'pending' | 'sent' | 'done' | 'failed' | 'cancelled';
export type IRecurrenceFreq = 'daily' | 'weekly' | 'monthly';

/** `until` é o instante (exclusivo) em que a série acaba; ausente, nunca termina. */
export type IRecurrenceApi =
  | { freq: IRecurrenceFreq; anchorDay?: number; anchorTime?: string; until?: string }
  | { freq: 'interval'; everyMinutes: number; window?: { start: string; end: string }; until?: string };

export type IReminderApi = {
  id: string;
  title: string;
  note: string | null;
  dueAt: string;
  /** Quando o aviso dispara (muda ao adiar). A API passa a enviar; ausente, vale dueAt. */
  notifyAt?: string;
  timezone: string;
  recurrence: IRecurrenceApi | null;
  status: IReminderStatus;
};

export type IUserApi = { id: string; email: string; timezone: string };

export type IPageApi<T> = { items: T[]; nextCursor: string | null };
