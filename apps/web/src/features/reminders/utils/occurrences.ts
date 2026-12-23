import { DateTime } from 'luxon';
import type { IRecurrenceApi } from '@/shared/@types/api';
import type { IEndInput } from '../types';

/**
 * Cópia da regra da API (apps/api/src/reminders/recurrence.ts) para a prévia responder na hora.
 * occurrences.test.ts roda os casos de lá e quebra se as duas divergirem; quem decide é sempre a API.
 */
type IInterval = Extract<IRecurrenceApi, { freq: 'interval' }>;
type ICalendar = Exclude<IRecurrenceApi, IInterval>;
type IWindow = NonNullable<IInterval['window']>;
export type ISummary = { next: Date[]; total: number | null; last: Date | null };

const PREVIEW = 4;
const localTime = (at: Date, timezone: string) => DateTime.fromJSDate(at, { zone: timezone });

function atTime(day: DateTime, time: string): DateTime {
  const [hour, minute] = time.split(':').map(Number);
  return day.startOf('day').set({ hour: hour!, minute: minute! });
}

function nextCalendar(previous: Date, timezone: string, recurrence: ICalendar): Date {
  const prev = localTime(previous, timezone);
  const time = recurrence.anchorTime ?? prev.toFormat('HH:mm');
  if (recurrence.freq !== 'monthly') return atTime(prev.plus({ days: recurrence.freq === 'daily' ? 1 : 7 }), time).toJSDate();
  const month = prev.startOf('month').plus({ months: 1 });
  return atTime(month.set({ day: Math.min(recurrence.anchorDay ?? prev.day, month.daysInMonth!) }), time).toJSDate();
}

/** Soma o intervalo; o que sair da faixa (ou do dia) vai para o próximo início de faixa. */
function stepInWindow(current: DateTime, everyMinutes: number, window: IWindow): DateTime {
  const next = current.plus({ minutes: everyMinutes });
  const time = next.toFormat('HH:mm');
  if (next.hasSame(current, 'day') && time >= window.start && time <= window.end) return next;
  const today = atTime(current, window.start);
  return today > current ? today : atTime(current.plus({ days: 1 }), window.start);
}

function nextInterval(previous: Date, timezone: string, { everyMinutes, window }: IInterval, after: Date): Date {
  if (!window) {
    const step = everyMinutes * 60_000;
    return new Date(previous.getTime() + Math.max(1, Math.floor((after.getTime() - previous.getTime()) / step) + 1) * step);
  }
  const target = localTime(after, timezone);
  let current: DateTime = localTime(previous, timezone);
  if (target.startOf('day') > current.startOf('day')) {
    current = atTime(target, window.start);
    if (current > target) return current.toJSDate();
  }
  do {
    current = stepInWindow(current, everyMinutes, window);
  } while (current <= target);
  return current.toJSDate();
}

export function nextOccurrenceAfter(previous: Date, timezone: string, recurrence: IRecurrenceApi, after: Date): Date | null {
  let due: Date;
  if (recurrence.freq === 'interval') {
    due = nextInterval(previous, timezone, recurrence, after);
  } else {
    due = nextCalendar(previous, timezone, recurrence);
    while (due <= after) due = nextCalendar(due, timezone, recurrence);
  }
  return recurrence.until && due >= new Date(recurrence.until) ? null : due;
}

export function resolveUntil(first: Date, timezone: string, freq: IRecurrenceApi['freq'], end: IEndInput): string {
  const until =
    end.type === 'date'
      ? DateTime.fromISO(end.date, { zone: timezone }).plus({ days: 1 }).startOf('day')
      : localTime(first, timezone).plus(freq === 'interval' ? { hours: end.days * 24 } : { days: end.days });
  return until.toJSDate().toISOString();
}

/** Início "Agora": o primeiro aviso vem depois de um intervalo ou, fora da faixa, no próximo início dela. */
export function firstDueFromNow(now: Date, timezone: string, everyMinutes: number, window?: IWindow): Date {
  if (!window) return new Date(now.getTime() + everyMinutes * 60_000);
  return stepInWindow(localTime(now, timezone), everyMinutes, window).toJSDate();
}

/** Total e último sem passar de um em um: um ano de 15 em 15 minutos são milhares de avisos a cada tecla. */
function countInterval(first: Date, until: Date, timezone: string, { everyMinutes, window }: IInterval) {
  const step = everyMinutes * 60_000;
  if (!window) {
    const total = Math.ceil((until.getTime() - first.getTime()) / step);
    return { total, last: new Date(first.getTime() + (total - 1) * step) };
  }
  let total = 0;
  let last = first.getTime();
  for (let start: DateTime = localTime(first, timezone); start.toMillis() < until.getTime(); start = atTime(start.plus({ days: 1 }), window.start)) {
    const end = Math.min(atTime(start, window.end).toMillis() + 59_999, until.getTime() - 1); // o minuto final vale inteiro
    const steps = Math.floor((end - start.toMillis()) / step);
    total += steps + 1;
    last = start.toMillis() + steps * step;
  }
  return { total, last: new Date(last) };
}

export function summarize(first: Date, timezone: string, recurrence: IRecurrenceApi): ISummary {
  const until = recurrence.until ? new Date(recurrence.until) : null;
  if (until && first >= until) return { next: [], total: 0, last: null };

  const next = [first];
  const advance = () => nextOccurrenceAfter(next.at(-1)!, timezone, recurrence, next.at(-1)!);
  for (let due = advance(); due && next.length < PREVIEW; due = advance()) next.push(due);
  if (!until) return { next, total: null, last: null };
  if (recurrence.freq === 'interval') return { next, ...countInterval(first, until, timezone, recurrence) };

  let total = 1;
  let last = first;
  for (let due = nextOccurrenceAfter(last, timezone, recurrence, last); due; due = nextOccurrenceAfter(last, timezone, recurrence, last)) {
    total++;
    last = due;
  }
  return { next, total, last };
}
