import { DateTime, IANAZone } from 'luxon';
import { z } from 'zod';
import { calendarFreq, everyMinutesSchema, windowSchema } from './recurrence.js';

export const MAX_TITLE_CHARS = 200;
export const MAX_NOTE_CHARS = 2000;
export const PAST_TOLERANCE_MS = 60_000;
export const PAST_MESSAGE = 'Escolha um horário que ainda não passou.';

/** Conta por ponto de código (um emoji vale um caractere), não por byte nem por unidade UTF-16. */
const charCount = (s: string) => [...s].length;

const title = z
  .string()
  .trim()
  .min(1)
  .refine((s) => charCount(s) <= MAX_TITLE_CHARS);

// Nota vazia (ou só espaços) vira null; null apaga a nota num PATCH.
const note = z
  .string()
  .trim()
  .refine((s) => charCount(s) <= MAX_NOTE_CHARS)
  .transform((s) => (s === '' ? null : s))
  .nullable();

const dueAt = z.iso.datetime({ offset: true }).transform((s) => new Date(s));

const timezone = z
  .string()
  .max(64)
  .refine((tz) => IANAZone.isValidZone(tz));

// O cliente escolhe como repete e quando termina; o servidor fixa o dia, o horário local e o instante do término.
const end = z
  .discriminatedUnion('type', [
    z.object({ type: z.literal('days'), days: z.number().int().min(1).max(365) }),
    z.object({
      type: z.literal('date'),
      date: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .refine((d) => DateTime.fromISO(d).isValid),
    }),
  ])
  .nullish();

const recurrenceInput = z.discriminatedUnion('freq', [
  z.object({ freq: calendarFreq, end }),
  z.object({ freq: z.literal('interval'), everyMinutes: everyMinutesSchema, window: windowSchema.nullish(), end }),
]);

export const createBody = z.object({
  title,
  note: note.optional(),
  dueAt,
  timezone,
  recurrence: recurrenceInput.nullish(),
});

export const patchBody = z
  .object({
    title: title.optional(),
    note: note.optional(),
    dueAt: dueAt.optional(),
    timezone: timezone.optional(),
    recurrence: recurrenceInput.nullable().optional(),
  })
  .refine((body) => Object.keys(body).length > 0);

export const snoozeBody = z.object({
  minutes: z.number().int().min(1).max(1440),
});

export const listQuery = z.object({
  status: z.enum(['pending', 'history']).default('pending'),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value: string) => UUID.test(value);

const cursorPayload = z.object({ d: z.iso.datetime(), i: z.uuid() });
export type Cursor = { dueAt: Date; id: string };

export function encodeCursor(cursor: Cursor): string {
  const payload = { d: cursor.dueAt.toISOString(), i: cursor.id };
  return Buffer.from(JSON.stringify(payload)).toString('base64url');
}

/** Devolve null se o cursor não for um que a própria API gerou. */
export function decodeCursor(raw: string): Cursor | null {
  try {
    const parsed = cursorPayload.safeParse(JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')));
    return parsed.success ? { dueAt: new Date(parsed.data.d), id: parsed.data.i } : null;
  } catch {
    return null;
  }
}

export const actionBody = z.object({
  token: z.string().min(1).max(2048),
  action: z.enum(['snooze', 'complete']),
});
