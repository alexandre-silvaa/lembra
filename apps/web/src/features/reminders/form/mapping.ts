import { DateTime } from 'luxon';
import type { IRecurrenceApi, IReminderApi } from '@/shared/@types/api';
import type { ICreateReminder, IEndInput, IRecurrenceInput } from '../types';
import { firstDueFromNow, resolveUntil, summarize } from '../utils/occurrences';
import { lastDayOf } from '../utils/recurrence';
import { formatTime, isoToLocalInput, localInputToIso, nextFullHourLocal } from '../utils/time';
import { everyMinutesOf, reminderFormSchema, type ReminderFormSchema } from './schema';

/** Tradução entre o formulário e a API, sem React: criar, editar (só o que mudou) e a prévia. */

const DEFAULTS = {
  every: '6',
  everyUnit: 'hours',
  startMode: 'now',
  endMode: 'never',
  endDays: '7',
  endDate: '',
  windowMode: 'all',
  windowStart: '08:00',
  windowEnd: '22:00',
} as const;

export function newValues(timezone: string, now: Date): ReminderFormSchema {
  return { ...DEFAULTS, title: '', note: undefined, when: nextFullHourLocal(timezone, now), timezone, recurrence: 'none' };
}

export function valuesOf({ title, note, dueAt, timezone, recurrence }: IReminderApi): ReminderFormSchema {
  const interval = recurrence?.freq === 'interval' ? recurrence : null;
  const inHours = !interval || interval.everyMinutes % 60 === 0;
  return {
    ...DEFAULTS,
    startMode: 'at', // a série já tem horário: "Agora" só existe ao criar
    title,
    note: note ?? undefined,
    when: isoToLocalInput(dueAt, timezone),
    timezone,
    recurrence: recurrence?.freq ?? 'none',
    ...(interval && {
      every: String(inHours ? interval.everyMinutes / 60 : interval.everyMinutes),
      everyUnit: inHours ? ('hours' as const) : ('minutes' as const),
    }),
    ...(interval?.window && { windowMode: 'range' as const, windowStart: interval.window.start, windowEnd: interval.window.end }),
    ...(recurrence?.until && { endMode: 'date' as const, endDate: lastDayOf(recurrence, timezone)! }),
  };
}

const windowOf = (values: ReminderFormSchema) =>
  values.windowMode === 'range' ? { start: values.windowStart, end: values.windowEnd } : undefined;

function endOf(values: ReminderFormSchema): IEndInput | null {
  if (values.endMode === 'days') return { type: 'days', days: Number(values.endDays) };
  if (values.endMode === 'date') return { type: 'date', date: values.endDate };
  return null;
}

/** A repetição sem o término, que tem regra própria ao editar. */
function patternOf(values: ReminderFormSchema): IRecurrenceInput | null {
  if (values.recurrence === 'none') return null;
  if (values.recurrence !== 'interval') return { freq: values.recurrence };
  const window = windowOf(values);
  return { freq: 'interval', everyMinutes: everyMinutesOf(values), ...(window && { window }) };
}

function dueOf(values: ReminderFormSchema, now: Date): string {
  return values.recurrence === 'interval' && values.startMode === 'now'
    ? firstDueFromNow(now, values.timezone, everyMinutesOf(values), windowOf(values)).toISOString()
    : localInputToIso(values.when, values.timezone);
}

/** `now` é a hora do toque em Salvar: a tela pode ter ficado aberta por muito tempo. */
export function toBody(values: ReminderFormSchema, now: Date): ICreateReminder {
  const pattern = patternOf(values);
  const end = endOf(values);
  return {
    title: values.title,
    ...(values.note !== undefined && { note: values.note }),
    dueAt: dueOf(values, now),
    timezone: values.timezone,
    recurrence: pattern && { ...pattern, ...(end && { end }) },
  };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Só o que mudou vai no PATCH; limpar a nota envia null e um término não tocado não é enviado. */
export function toPatch(values: ReminderFormSchema, original: IReminderApi): Partial<ICreateReminder> {
  const initial = valuesOf(original);
  const patch: Partial<ICreateReminder> = {};
  if (values.title !== original.title) patch.title = values.title;
  if ((values.note ?? null) !== original.note) patch.note = values.note ?? null;
  if (values.when !== initial.when || values.timezone !== initial.timezone) patch.dueAt = localInputToIso(values.when, values.timezone);
  if (values.timezone !== original.timezone) patch.timezone = values.timezone;

  const pattern = patternOf(values);
  const endChanged = !same(endOf(values), endOf(initial));
  if (!pattern) {
    if (original.recurrence) patch.recurrence = null;
  } else if (endChanged || !same(pattern, patternOf(initial))) {
    patch.recurrence = { ...pattern, ...(endChanged && { end: endOf(values) }) };
  }
  return patch;
}

function moment(at: Date, timezone: string, now: Date): string {
  const day = DateTime.fromJSDate(at, { zone: timezone });
  const today = DateTime.fromJSDate(now, { zone: timezone });
  const label = day.hasSame(today, 'day') ? 'hoje' : day.hasSame(today.plus({ days: 1 }), 'day') ? 'amanhã' : `em ${day.toFormat('dd/MM')}`;
  return `${label} às ${formatTime(at.toISOString(), timezone)}`;
}

/** Texto da prévia, ou null quando não repete ou falta algo válido para calcular. */
export function previewOf(values: ReminderFormSchema, now: Date, original?: IReminderApi): string[] | null {
  const pattern = patternOf(values);
  if (!pattern || !reminderFormSchema.isValidSync({ ...values, title: 'x', note: undefined }, { context: { unchangedWhen: values.when } })) return null;

  const { timezone } = values;
  const first = new Date(dueOf(values, now));
  const local = DateTime.fromJSDate(first, { zone: timezone });
  const end = endOf(values);
  const untouched = original?.recurrence?.until && same(end, endOf(valuesOf(original))) ? original.recurrence.until : undefined;
  const until = untouched ?? (end ? resolveUntil(first, timezone, pattern.freq, end) : undefined);
  const recurrence: IRecurrenceApi =
    pattern.freq === 'interval'
      ? { freq: 'interval', everyMinutes: pattern.everyMinutes, window: pattern.window, until }
      : { freq: pattern.freq, anchorDay: local.day, anchorTime: local.toFormat('HH:mm'), until };

  const { next, total, last } = summarize(first, timezone, recurrence);
  if (total === 0) return null; // a API responde com a mensagem do término
  const say = (at: Date) => moment(at, timezone, now);
  if (total === 1) return [`1 aviso, ${say(first)}.`];
  const upcoming = `Próximos avisos: ${next.map(say).join(', ')}.`;
  return total && last ? [`${total} avisos. Primeiro ${say(first)}, último ${say(last)}.`, upcoming] : [upcoming];
}
