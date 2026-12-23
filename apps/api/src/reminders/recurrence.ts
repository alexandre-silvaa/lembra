import { DateTime } from 'luxon';
import { z } from 'zod';

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export const MIN_INTERVAL_MINUTES = 15;
export const MAX_INTERVAL_MINUTES = 1440;

export const calendarFreq = z.enum(['daily', 'weekly', 'monthly']);
export type CalendarFreq = z.infer<typeof calendarFreq>;

export const everyMinutesSchema = z.number().int().min(MIN_INTERVAL_MINUTES).max(MAX_INTERVAL_MINUTES);

/** Faixa do dia no fuso do lembrete; início e fim valem, e ela não atravessa a meia-noite. */
export const windowSchema = z
  .object({ start: z.string().regex(HHMM), end: z.string().regex(HHMM) })
  .refine((w) => w.start < w.end);
export type Window = z.infer<typeof windowSchema>;

/** Instante em que a série acaba (exclusivo). Ausente: nunca termina. */
const until = z.iso.datetime().optional();

const calendarSchema = z.object({
  freq: calendarFreq,
  /** Dia do mês da primeira ocorrência (1 a 31); no mensal, limitado ao último dia de cada mês. */
  anchorDay: z.number().int().min(1).max(31).optional(),
  /** Horário local original ("HH:mm"); evita que a série derive depois de um horário inexistente. */
  anchorTime: z.string().regex(HHMM).optional(),
  until,
});

const intervalSchema = z.object({
  freq: z.literal('interval'),
  everyMinutes: everyMinutesSchema,
  window: windowSchema.optional(),
  until,
});

export const recurrenceSchema = z.discriminatedUnion('freq', [calendarSchema, intervalSchema]);

export type CalendarRecurrence = z.infer<typeof calendarSchema>;
export type IntervalRecurrence = z.infer<typeof intervalSchema>;
export type Recurrence = z.infer<typeof recurrenceSchema>;

export type EndInput = { type: 'days'; days: number } | { type: 'date'; date: string };

function localTime(at: Date, timezone: string): DateTime {
  const local = DateTime.fromJSDate(at, { zone: timezone });
  if (!local.isValid) throw new Error(`Fuso horário inválido: ${timezone}`);
  return local;
}

/**
 * Próxima ocorrência depois de `previousDue`, calculada no relógio local do fuso
 * (o horário local se mantém ao atravessar mudanças de horário de verão).
 * Um horário local que não existe naquele dia vai para o próximo instante válido.
 */
export function nextOccurrence(previousDue: Date, timezone: string, recurrence: CalendarRecurrence): Date {
  const prev = localTime(previousDue, timezone);

  const [hour = prev.hour, minute = prev.minute] = recurrence.anchorTime
    ? recurrence.anchorTime.split(':').map(Number)
    : [];

  let target: { year: number; month: number; day: number };
  if (recurrence.freq === 'daily') {
    const d = prev.plus({ days: 1 });
    target = { year: d.year, month: d.month, day: d.day };
  } else if (recurrence.freq === 'weekly') {
    const d = prev.plus({ days: 7 });
    target = { year: d.year, month: d.month, day: d.day };
  } else {
    const firstOfNext = prev.startOf('month').plus({ months: 1 });
    const day = Math.min(recurrence.anchorDay ?? prev.day, firstOfNext.daysInMonth ?? 28);
    target = { year: firstOfNext.year, month: firstOfNext.month, day };
  }

  const next = DateTime.fromObject({ ...target, hour, minute }, { zone: timezone });
  if (!next.isValid || next.toMillis() <= previousDue.getTime()) {
    throw new Error('Não foi possível calcular a próxima ocorrência.');
  }
  return next.toJSDate();
}

const MAX_CATCH_UP_STEPS = 5000;

const inside = (local: DateTime, window: Window): boolean => {
  const time = local.toFormat('HH:mm');
  return time >= window.start && time <= window.end;
};

export const isInsideWindow = (at: Date, timezone: string, window: Window): boolean =>
  inside(localTime(at, timezone), window);

const windowStart = (day: DateTime, window: Window): DateTime => {
  const [hour, minute] = window.start.split(':').map(Number);
  return day.startOf('day').set({ hour: hour!, minute: minute! });
};

/** Soma o intervalo; o que sair da faixa (ou do dia) vai para o próximo início de faixa. */
function stepInWindow(current: DateTime, everyMinutes: number, window: Window): DateTime {
  const next = current.plus({ minutes: everyMinutes });
  if (next.hasSame(current, 'day') && inside(next, window)) return next;
  const today = windowStart(current, window);
  return today > current ? today : windowStart(current.plus({ days: 1 }), window);
}

function nextInterval(previousDue: Date, timezone: string, recurrence: IntervalRecurrence, after: Date): Date {
  const { everyMinutes, window } = recurrence;
  if (!window) {
    const step = everyMinutes * 60_000;
    const steps = Math.max(1, Math.floor((after.getTime() - previousDue.getTime()) / step) + 1);
    return new Date(previousDue.getTime() + steps * step);
  }
  const target = localTime(after, timezone);
  let current = localTime(previousDue, timezone);
  // Em outro dia a contagem recomeça no início da faixa: pula direto para lá, sem percorrer os dias parados.
  if (target.startOf('day') > current.startOf('day')) {
    current = windowStart(target, window);
    if (current > target) return current.toJSDate();
  }
  do {
    current = stepInWindow(current, everyMinutes, window);
  } while (current <= target);
  return current.toJSDate();
}

function nextCalendar(previousDue: Date, timezone: string, recurrence: CalendarRecurrence, after: Date): Date {
  let due = nextOccurrence(previousDue, timezone, recurrence);
  for (let i = 0; due <= after && i < MAX_CATCH_UP_STEPS; i++) {
    due = nextOccurrence(due, timezone, recurrence);
  }
  return due;
}

/**
 * Primeira ocorrência estritamente depois de `after`, ou null se a série já terminou. Não acumula atrasos
 * de uma série esquecida e mantém os horários originais ao alcançar o presente.
 */
export function nextOccurrenceAfter(
  previousDue: Date,
  timezone: string,
  recurrence: Recurrence,
  after: Date,
): Date | null {
  const due =
    recurrence.freq === 'interval'
      ? nextInterval(previousDue, timezone, recurrence, after)
      : nextCalendar(previousDue, timezone, recurrence, after);
  return recurrence.until && due >= new Date(recurrence.until) ? null : due;
}

/**
 * Transforma "por N dias" ou "até tal data" no instante em que a série acaba. No intervalo, N dias são
 * N × 24 h (a quantidade de avisos não muda com o horário de verão); nas demais, dias do calendário.
 */
export function resolveUntil(firstDue: Date, timezone: string, freq: Recurrence['freq'], end: EndInput): string {
  const first = localTime(firstDue, timezone);
  if (end.type === 'days') {
    return (freq === 'interval' ? first.plus({ hours: end.days * 24 }) : first.plus({ days: end.days })).toJSDate().toISOString();
  }
  const day = DateTime.fromISO(end.date, { zone: timezone });
  if (!day.isValid) throw new Error('Data de término inválida.');
  return day.plus({ days: 1 }).startOf('day').toJSDate().toISOString();
}
