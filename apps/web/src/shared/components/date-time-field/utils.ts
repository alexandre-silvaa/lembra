import { DateTime } from 'luxon';

// Aqui um dia é só um dia do calendário ("YYYY-MM-DD"); UTC evita que o fuso do aparelho o desloque.
const parse = (date: string) => DateTime.fromISO(date, { zone: 'utc', locale: 'pt-BR' });

/** Semanas do mês, de domingo a sábado; null onde o dia é de outro mês. */
export function buildMonth(year: number, month: number): (string | null)[][] {
  const first = DateTime.utc(year, month, 1);
  const before = first.weekday % 7; // luxon: segunda 1 ... domingo 7
  const total = first.daysInMonth!;
  return Array.from({ length: Math.ceil((before + total) / 7) }, (_, week) =>
    Array.from({ length: 7 }, (_, weekday) => {
      const day = week * 7 + weekday - before + 1;
      return day >= 1 && day <= total ? first.set({ day }).toISODate()! : null;
    }),
  );
}

/** Para onde cada tecla leva no calendário (padrão grid do WAI-ARIA); null se a tecla não navega. */
export function moveDay(date: string, key: string): string | null {
  const day = parse(date);
  const moves: Record<string, () => DateTime> = {
    ArrowLeft: () => day.minus({ days: 1 }),
    ArrowRight: () => day.plus({ days: 1 }),
    ArrowUp: () => day.minus({ weeks: 1 }),
    ArrowDown: () => day.plus({ weeks: 1 }),
    Home: () => day.minus({ days: day.weekday % 7 }),
    End: () => day.plus({ days: 6 - (day.weekday % 7) }),
    PageUp: () => day.minus({ months: 1 }),
    PageDown: () => day.plus({ months: 1 }),
  };
  return Object.hasOwn(moves, key) ? moves[key]!().toISODate() : null;
}

export const addDays = (date: string, days: number) => parse(date).plus({ days }).toISODate()!;
export const todayIn = (timezone: string, now: Date) => DateTime.fromJSDate(now, { zone: timezone }).toISODate()!;
/** "quarta-feira, 23 de dezembro de 2026" */
export const fullDay = (date: string) => parse(date).toFormat("cccc, d 'de' LLLL 'de' yyyy");
/** "qua., 23 de dez."; o ano só aparece quando não é o atual. */
export const shortDay = (date: string, today: string) =>
  parse(date).toFormat(date.slice(0, 4) === today.slice(0, 4) ? "ccc, d 'de' LLL" : "ccc, d 'de' LLL 'de' yyyy");
export const monthName = (date: string) => parse(date).toFormat("LLLL 'de' yyyy");
