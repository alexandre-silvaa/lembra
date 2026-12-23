import type { IReminderApi } from '@/shared/@types/api';

const byDue = (a: IReminderApi, b: IReminderApi) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime();

/** O próximo a vencer; se tudo já venceu, o mais atrasado. Só conta o que ainda está pendente. */
export function pickNext(items: readonly IReminderApi[], now: Date): IReminderApi | null {
  const pending = items.filter((item) => item.status === 'pending').sort(byDue);
  return pending.find((item) => new Date(item.dueAt).getTime() >= now.getTime()) ?? pending[0] ?? null;
}
