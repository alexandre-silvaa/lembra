import { DateTime } from 'luxon';

export type IPeriod = 'dawn' | 'morning' | 'afternoon' | 'night';

export const PERIODS: readonly { id: IPeriod; label: string; until: number }[] = [
  { id: 'dawn', label: 'Madrugada', until: 5 },
  { id: 'morning', label: 'Manhã', until: 12 },
  { id: 'afternoon', label: 'Tarde', until: 18 },
  { id: 'night', label: 'Noite', until: 24 },
];

export function periodOf(iso: string, timezone: string): IPeriod {
  const { hour } = DateTime.fromISO(iso, { zone: timezone });
  return PERIODS.find((period) => hour < period.until)!.id;
}
