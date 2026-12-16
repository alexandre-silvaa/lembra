import type { IReminderApi } from '@/shared/@types/api';
import { formatDayLabel } from './time';

export type IReminderGroup = { label: string; items: IReminderApi[] };

const byDue = (a: IReminderApi, b: IReminderApi) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime();

export function groupByDay(items: readonly IReminderApi[], now: Date): IReminderGroup[] {
  const groups: IReminderGroup[] = [];
  for (const item of [...items].sort(byDue)) {
    const label = formatDayLabel(item.dueAt, item.timezone, now);
    const last = groups[groups.length - 1];
    if (last && last.label === label) last.items.push(item);
    else groups.push({ label, items: [item] });
  }
  return groups;
}

/** O próximo a vencer; se tudo já venceu, o mais atrasado. Só conta o que ainda está pendente. */
export function pickNext(items: readonly IReminderApi[], now: Date): IReminderApi | null {
  const pending = items.filter((item) => item.status === 'pending').sort(byDue);
  return pending.find((item) => new Date(item.dueAt).getTime() >= now.getTime()) ?? pending[0] ?? null;
}
