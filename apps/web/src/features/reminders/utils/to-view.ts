import type { IReminderApi } from '@/shared/@types/api';
import type { IReminderView } from '../home/types';
import { describeRecurrence } from './recurrence';
import { formatRelative, formatTime } from './time';

/** DTO da API → o que a tela exibe (a transformação é do container, não da presentation). */
export function toView(reminder: IReminderApi, now: Date): IReminderView {
  const due = new Date(reminder.dueAt).getTime();
  const notify = new Date(reminder.notifyAt ?? reminder.dueAt).getTime();
  const base = {
    id: reminder.id,
    timezone: reminder.timezone,
    time: formatTime(reminder.dueAt, reminder.timezone),
    at: due,
    title: reminder.title,
    repeats: reminder.recurrence ? describeRecurrence(reminder.recurrence, reminder.timezone) : undefined,
  };

  if (reminder.status === 'sent') return { ...base, state: 'sent', badge: 'Avisado' };
  if (notify > now.getTime() && due < now.getTime()) {
    return { ...base, at: notify, state: 'snoozed', badge: `Adiado até ${formatTime(reminder.notifyAt!, reminder.timezone)}` };
  }
  if (due < now.getTime()) {
    return { ...base, state: 'overdue', badge: `Atrasado ${formatRelative(reminder.dueAt, now)}` };
  }
  return { ...base, state: 'pending' };
}
