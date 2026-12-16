export type IReminderStatus = 'pending' | 'sent' | 'done' | 'failed' | 'cancelled';
export type IRecurrenceFreq = 'daily' | 'weekly' | 'monthly';

export type IReminderApi = {
  id: string;
  title: string;
  note: string | null;
  dueAt: string;
  /** Quando o aviso dispara (muda ao adiar). A API passa a enviar; ausente, vale dueAt. */
  notifyAt?: string;
  timezone: string;
  recurrence: { freq: IRecurrenceFreq } | null;
  status: IReminderStatus;
};

export type IUserApi = { id: string; email: string; timezone: string };

export type IPageApi<T> = { items: T[]; nextCursor: string | null };
