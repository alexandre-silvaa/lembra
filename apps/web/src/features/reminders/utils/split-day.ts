import type { IReminderApi } from '@/shared/@types/api';
import type { IPeriodView, IReminderGroupView, IReminderView } from '../home/types';
import { pickNext } from './group';
import { PERIODS, periodOf } from './periods';
import { formatDayLabel, formatRelative } from './time';
import { toView } from './to-view';

export type IDaySplit = {
  attention: { ruler: IReminderView[]; periods: IReminderView[] };
  today: IReminderView[];
  periods: IPeriodView[];
  later: IReminderGroupView[];
};

const needsAttention = (row: IReminderView) => row.state === 'overdue' || row.state === 'sent';

/** Reparte os lembretes entre as partes da tela inicial. As duas visões mostram sempre os mesmos. */
export function splitDay(reminders: readonly IReminderApi[], now: Date, timezone: string): IDaySplit {
  const nextId = pickNext(reminders, now)?.id;
  const rows = reminders
    .map((item) => {
      const row = toView(item, now);
      return item.id === nextId && row.state === 'pending' ? { ...row, relative: formatRelative(item.dueAt, now) } : row;
    })
    .sort((a, b) => a.at - b.at);
  const dayOf = (row: IReminderView) => formatDayLabel(new Date(row.at).toISOString(), row.timezone, now);
  const isToday = (row: IReminderView) => dayOf(row) === 'Hoje';

  const late = rows.filter((row) => needsAttention(row));
  const today = rows.filter((row) => !needsAttention(row) && isToday(row));
  const later = new Map<string, IReminderView[]>();
  for (const row of rows) {
    if (needsAttention(row) || isToday(row)) continue;
    const label = dayOf(row);
    later.set(label, [...(later.get(label) ?? []), row]);
  }

  const inBands = rows.filter(isToday);
  const current = PERIODS.findIndex((period) => period.id === periodOf(now.toISOString(), timezone));
  const periods = PERIODS.map((period, index) => ({
    id: period.id,
    label: period.label,
    rows: inBands.filter((row) => periodOf(new Date(row.at).toISOString(), row.timezone) === period.id),
    current: index === current,
    past: index < current,
  })).filter((period) => period.id !== 'dawn' || period.rows.length > 0);

  return {
    attention: { ruler: late, periods: late.filter((row) => !isToday(row)) },
    today,
    periods,
    later: [...later].map(([label, items]) => ({ label, rows: items })),
  };
}
