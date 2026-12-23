import { DateTime } from 'luxon';
import {
  isInsideWindow,
  resolveUntil,
  type CalendarFreq,
  type CalendarRecurrence,
  type EndInput,
  type Recurrence,
  type Window,
} from './recurrence.js';

export const WINDOW_MESSAGE = 'O primeiro aviso precisa estar dentro da faixa de horário.';
export const END_MESSAGE = 'O término precisa ser depois do primeiro aviso.';
export const END_TOO_FAR_MESSAGE = 'O término pode ser até um ano depois do primeiro aviso.';
const MAX_END_DAYS = 366;

/** `end` ausente: mantém o término que a série já tinha; null: nunca termina. */
export type RecurrenceInput =
  | { freq: CalendarFreq; end?: EndInput | null | undefined }
  | { freq: 'interval'; everyMinutes: number; window?: Window | null | undefined; end?: EndInput | null | undefined };

/** Repetição que não combina com o horário do lembrete; a mensagem vai para a pessoa (422). */
export class InvalidScheduleError extends Error {}

/** Fixa o dia (no mensal) e o horário local da série a partir da ocorrência dada. */
export function anchored(freq: CalendarFreq, due: Date, timezone: string, until: string | undefined): CalendarRecurrence {
  const local = DateTime.fromJSDate(due, { zone: timezone });
  return {
    freq,
    ...(freq === 'monthly' && { anchorDay: local.day }),
    anchorTime: local.toFormat('HH:mm'),
    ...(until && { until }),
  };
}

export function buildRecurrence(
  input: RecurrenceInput,
  due: Date,
  timezone: string,
  current: Recurrence | null = null,
): Recurrence {
  const until =
    input.end === undefined ? current?.until : input.end ? resolveUntil(due, timezone, input.freq, input.end) : undefined;
  if (input.end?.type === 'date') {
    const lastDay = DateTime.fromJSDate(due, { zone: timezone }).startOf('day').plus({ days: MAX_END_DAYS });
    if (DateTime.fromISO(input.end.date, { zone: timezone }) > lastDay) throw new InvalidScheduleError(END_TOO_FAR_MESSAGE);
  }
  if (input.freq !== 'interval') return anchored(input.freq, due, timezone, until);
  return {
    freq: 'interval',
    everyMinutes: input.everyMinutes,
    ...(input.window && { window: input.window }),
    ...(until && { until }),
  };
}

export function assertEndsAfter(recurrence: Recurrence, due: Date): void {
  if (recurrence.until && new Date(recurrence.until) <= due) throw new InvalidScheduleError(END_MESSAGE);
}

export function assertInsideWindow(recurrence: Recurrence, due: Date, timezone: string): void {
  if (recurrence.freq === 'interval' && recurrence.window && !isInsideWindow(due, timezone, recurrence.window)) {
    throw new InvalidScheduleError(WINDOW_MESSAGE);
  }
}
