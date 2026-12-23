import { DateTime } from 'luxon';
import type { IRecurrenceApi, IRecurrenceFreq } from '@/shared/@types/api';

export type IRecurrenceChoice = 'none' | IRecurrenceFreq;

export const RECURRENCE_OPTIONS: readonly { value: IRecurrenceChoice; label: string }[] = [
  { value: 'none', label: 'Não repete' },
  { value: 'daily', label: 'Todo dia' },
  { value: 'weekly', label: 'Toda semana' },
  { value: 'monthly', label: 'Todo mês' },
];

export const toRecurrenceBody = (choice: IRecurrenceChoice): { freq: IRecurrenceFreq } | null =>
  choice === 'none' ? null : { freq: choice };

const FREQ_LABEL: Record<IRecurrenceFreq, string> = { daily: 'Todo dia', weekly: 'Toda semana', monthly: 'Todo mês' };

const hour = (time: string) => time.replace(/^0/, '');

/** O último dia com aviso: `until` é exclusivo, então o dia dele só conta se ainda couber um aviso antes. */
function lastDay(recurrence: IRecurrenceApi, timezone: string): string | null {
  if (!recurrence.until) return null;
  const end = DateTime.fromISO(recurrence.until, { zone: timezone }).minus({ milliseconds: 1 });
  const missed = recurrence.freq !== 'interval' && recurrence.anchorTime !== undefined && end.toFormat('HH:mm') < recurrence.anchorTime;
  return (missed ? end.minus({ days: 1 }) : end).toFormat('dd/MM');
}

/** "A cada 6 horas, das 8:00 às 22:00, até 30/12". */
export function describeRecurrence(recurrence: IRecurrenceApi, timezone: string): string {
  const parts: string[] = [];
  if (recurrence.freq === 'interval') {
    const { everyMinutes, window } = recurrence;
    const whole = everyMinutes % 60 === 0;
    const amount = whole ? everyMinutes / 60 : everyMinutes;
    parts.push(`A cada ${amount} ${whole ? (amount === 1 ? 'hora' : 'horas') : 'minutos'}`);
    if (window) parts.push(`das ${hour(window.start)} às ${hour(window.end)}`);
  } else {
    parts.push(FREQ_LABEL[recurrence.freq]);
  }
  const last = lastDay(recurrence, timezone);
  if (last) parts.push(`até ${last}`);
  return parts.join(', ');
}
