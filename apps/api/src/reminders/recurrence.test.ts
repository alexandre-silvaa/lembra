import { describe, expect, it } from 'vitest';
import { isInsideWindow, nextOccurrence, nextOccurrenceAfter, recurrenceSchema, resolveUntil, type Recurrence } from './recurrence.js';
import cases from './recurrence-cases.json' with { type: 'json' };

const utc = (iso: string) => new Date(iso);
const iso = (d: Date | null) => d?.toISOString() ?? null;

describe('nextOccurrence', () => {
  it('diária: mantém o horário local depois que o relógio adianta', () => {
    // 08:00 em Nova York (EST) em 07/03/2026 -> 08:00 (EDT) em 08/03/2026
    const next = nextOccurrence(utc('2026-03-07T13:00:00Z'), 'America/New_York', { freq: 'daily' });
    expect(iso(next)).toBe('2026-03-08T12:00:00.000Z');
  });

  it('horário inexistente (02:30 no dia em que adianta) vai para o próximo instante válido', () => {
    const next = nextOccurrence(utc('2026-03-07T07:30:00Z'), 'America/New_York', { freq: 'daily' });
    expect(iso(next)).toBe('2026-03-08T07:30:00.000Z'); // 03:30 EDT
  });

  it('com anchorTime a série volta às 02:30 locais no dia seguinte ao horário inexistente', () => {
    const next = nextOccurrence(utc('2026-03-08T07:30:00Z'), 'America/New_York', {
      freq: 'daily',
      anchorTime: '02:30',
    });
    expect(iso(next)).toBe('2026-03-09T06:30:00.000Z'); // 02:30 EDT
  });

  it('semanal: soma 7 dias locais, mesmo atravessando a mudança de horário', () => {
    const next = nextOccurrence(utc('2026-03-04T13:00:00Z'), 'America/New_York', { freq: 'weekly' });
    expect(iso(next)).toBe('2026-03-11T12:00:00.000Z');
  });

  it('mensal dia 31: 31/jan -> 28/fev -> 31/mar (usa anchorDay)', () => {
    const rec = { freq: 'monthly', anchorDay: 31 } as const;
    const fev = nextOccurrence(utc('2026-01-31T13:00:00Z'), 'America/Sao_Paulo', rec);
    expect(iso(fev)).toBe('2026-02-28T13:00:00.000Z');
    expect(iso(nextOccurrence(fev, 'America/Sao_Paulo', rec))).toBe('2026-03-31T13:00:00.000Z');
  });

  it('mensal dia 29: fevereiro de ano comum vai ao dia 28 e o bissexto ao dia 29', () => {
    const rec = { freq: 'monthly', anchorDay: 29 } as const;
    expect(iso(nextOccurrence(utc('2027-01-29T10:00:00Z'), 'UTC', rec))).toBe('2027-02-28T10:00:00.000Z');
    expect(iso(nextOccurrence(utc('2028-01-29T10:00:00Z'), 'UTC', rec))).toBe('2028-02-29T10:00:00.000Z');
  });

  it('mensal: dezembro passa para janeiro do ano seguinte', () => {
    const next = nextOccurrence(utc('2026-12-15T09:00:00Z'), 'UTC', { freq: 'monthly' });
    expect(iso(next)).toBe('2027-01-15T09:00:00.000Z');
  });

  it('a próxima ocorrência é sempre posterior à anterior', () => {
    const zones = ['UTC', 'America/New_York', 'America/Sao_Paulo', 'Asia/Kolkata'];
    let current = utc('2026-01-31T23:30:00Z');
    for (const zone of zones) {
      for (const freq of ['daily', 'weekly', 'monthly'] as const) {
        const next = nextOccurrence(current, zone, { freq });
        expect(next.getTime()).toBeGreaterThan(current.getTime());
        current = next;
      }
    }
  });

  it('fuso desconhecido lança erro', () => {
    expect(() => nextOccurrence(utc('2026-01-01T00:00:00Z'), 'Marte/Olimpo', { freq: 'daily' })).toThrow();
  });
});

describe('nextOccurrenceAfter', () => {
  it('pula as ocorrências já vencidas e devolve a primeira depois de "after"', () => {
    const now = utc('2026-12-14T12:00:00Z');
    const next = nextOccurrenceAfter(utc('2026-12-09T09:30:00Z'), 'UTC', { freq: 'daily' }, now);
    expect(iso(next)).toBe('2026-12-15T09:30:00.000Z');
  });

  it('é estritamente depois de "after": uma ocorrência exatamente em "after" não vale', () => {
    const next = nextOccurrenceAfter(utc('2026-12-13T09:30:00Z'), 'UTC', { freq: 'daily' }, utc('2026-12-14T09:30:00Z'));
    expect(iso(next)).toBe('2026-12-15T09:30:00.000Z');
  });

  it('sem atraso, equivale a nextOccurrence', () => {
    const prev = utc('2026-12-14T09:30:00Z');
    const next = nextOccurrenceAfter(prev, 'America/Sao_Paulo', { freq: 'weekly' }, utc('2026-12-14T09:00:00Z'));
    expect(iso(next)).toBe(iso(nextOccurrence(prev, 'America/Sao_Paulo', { freq: 'weekly' })));
  });

  it('mensal atrasado preserva o dia fixado (31) ao alcançar o presente', () => {
    const rec = { freq: 'monthly', anchorDay: 31 } as const;
    const next = nextOccurrenceAfter(utc('2026-01-31T10:00:00Z'), 'UTC', rec, utc('2026-04-10T00:00:00Z'));
    expect(iso(next)).toBe('2026-04-30T10:00:00.000Z');
  });
});

describe('recurrenceSchema', () => {
  it('aceita diária, semanal e mensal', () => {
    for (const freq of ['daily', 'weekly', 'monthly']) {
      expect(recurrenceSchema.safeParse({ freq }).success).toBe(true);
    }
  });

  it('rejeita frequência desconhecida', () => {
    expect(recurrenceSchema.safeParse({ freq: 'hourly' }).success).toBe(false);
  });

  it('rejeita anchorDay fora de 1..31 e anchorTime fora do formato HH:mm', () => {
    expect(recurrenceSchema.safeParse({ freq: 'monthly', anchorDay: 0 }).success).toBe(false);
    expect(recurrenceSchema.safeParse({ freq: 'monthly', anchorDay: 32 }).success).toBe(false);
    expect(recurrenceSchema.safeParse({ freq: 'daily', anchorTime: '25:00' }).success).toBe(false);
    expect(recurrenceSchema.safeParse({ freq: 'daily', anchorTime: '8:00' }).success).toBe(false);
    expect(recurrenceSchema.safeParse({ freq: 'daily', anchorTime: '08:00' }).success).toBe(true);
  });
});

// Os mesmos casos travam a cópia do cálculo no front (prévia do formulário).
describe('casos compartilhados com o front', () => {
  it.each(cases)('$name', ({ previousDue, timezone, recurrence, after, expected }) => {
    const parsed = recurrenceSchema.parse(recurrence);
    expect(iso(nextOccurrenceAfter(utc(previousDue), timezone, parsed, utc(after)))).toBe(expected);
  });
});

describe('término da série', () => {
  const series = (first: Date, timezone: string, rec: Recurrence): Date[] => {
    const all = [first];
    for (let n = nextOccurrenceAfter(first, timezone, rec, first); n; n = nextOccurrenceAfter(n, timezone, rec, n)) all.push(n);
    return all;
  };

  it('6 em 6 horas por 7 dias dá 28 avisos', () => {
    const first = utc('2026-12-23T17:00:00Z');
    const until = resolveUntil(first, 'America/Sao_Paulo', 'interval', { type: 'days', days: 7 });
    const all = series(first, 'America/Sao_Paulo', { freq: 'interval', everyMinutes: 360, until });
    expect(all).toHaveLength(28);
    expect(iso(all.at(-1)!)).toBe('2026-12-30T11:00:00.000Z'); // 08:00 local
  });

  it('continua dando 28 avisos na semana em que o relógio adianta', () => {
    const first = utc('2026-03-07T13:00:00Z');
    const until = resolveUntil(first, 'America/New_York', 'interval', { type: 'days', days: 7 });
    expect(series(first, 'America/New_York', { freq: 'interval', everyMinutes: 360, until })).toHaveLength(28);
  });

  it('todo dia por 10 dias dá 10 avisos, mesmo com mudança de horário', () => {
    const first = utc('2026-03-07T13:00:00Z');
    const until = resolveUntil(first, 'America/New_York', 'daily', { type: 'days', days: 10 });
    expect(series(first, 'America/New_York', { freq: 'daily', anchorTime: '08:00', until })).toHaveLength(10);
  });

  it('término em data inclui os avisos daquele dia, no fuso do lembrete', () => {
    const until = resolveUntil(utc('2026-12-23T17:00:00Z'), 'America/Sao_Paulo', 'interval', { type: 'date', date: '2026-12-24' });
    expect(until).toBe('2026-12-25T03:00:00.000Z');
  });
});

describe('isInsideWindow', () => {
  it.each([
    ['2026-12-23T10:59:00Z', false],
    ['2026-12-23T11:00:00Z', true],
    ['2026-12-24T01:00:00Z', true],
    ['2026-12-24T01:01:00Z', false],
  ])('%s na faixa 08:00 a 22:00 de São Paulo: %s', (at, expected) => {
    expect(isInsideWindow(utc(at), 'America/Sao_Paulo', { start: '08:00', end: '22:00' })).toBe(expected);
  });
});

describe('recurrenceSchema, intervalo', () => {
  it.each([[14], [1441], [90.5]])('rejeita %s minutos', (everyMinutes) => {
    expect(recurrenceSchema.safeParse({ freq: 'interval', everyMinutes }).success).toBe(false);
  });

  it.each([['22:00', '08:00'], ['08:00', '08:00'], ['8:00', '22:00']])('rejeita a faixa %s a %s', (start, end) => {
    expect(recurrenceSchema.safeParse({ freq: 'interval', everyMinutes: 60, window: { start, end } }).success).toBe(false);
  });
});
