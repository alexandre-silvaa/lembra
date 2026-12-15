import { DateTime } from 'luxon';
import { z } from 'zod';

export const recurrenceSchema = z.object({
  freq: z.enum(['daily', 'weekly', 'monthly']),
  /** Dia do mês da primeira ocorrência (1 a 31); no mensal, limitado ao último dia de cada mês. */
  anchorDay: z.number().int().min(1).max(31).optional(),
  /** Horário local original ("HH:mm"); evita que a série derive depois de um horário inexistente. */
  anchorTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .optional(),
});

export type Recurrence = z.infer<typeof recurrenceSchema>;

/**
 * Próxima ocorrência depois de `previousDue`, calculada no relógio local do fuso
 * (o horário local se mantém ao atravessar mudanças de horário de verão).
 * Um horário local que não existe naquele dia vai para o próximo instante válido.
 */
export function nextOccurrence(previousDue: Date, timezone: string, recurrence: Recurrence): Date {
  const prev = DateTime.fromJSDate(previousDue, { zone: timezone });
  if (!prev.isValid) {
    throw new Error(`Fuso horário inválido: ${timezone}`);
  }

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

/**
 * Primeira ocorrência estritamente depois de `after`: não acumula atrasos de uma série esquecida,
 * mantendo o dia e o horário fixados (anchorDay, anchorTime) ao alcançar o presente.
 */
export function nextOccurrenceAfter(
  previousDue: Date,
  timezone: string,
  recurrence: Recurrence,
  after: Date,
): Date {
  let due = nextOccurrence(previousDue, timezone, recurrence);
  for (let i = 0; due <= after && i < MAX_CATCH_UP_STEPS; i++) {
    due = nextOccurrence(due, timezone, recurrence);
  }
  return due;
}
