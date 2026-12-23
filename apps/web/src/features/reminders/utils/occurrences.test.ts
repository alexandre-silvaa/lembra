import { describe, expect, it } from 'vitest';
import type { IRecurrenceApi } from '@/shared/@types/api';
// Os mesmos casos da API: se a regra mudar lá, este teste quebra aqui.
import cases from '../../../../../api/src/reminders/recurrence-cases.json';
import { firstDueFromNow, nextOccurrenceAfter, resolveUntil, summarize } from './occurrences';

const SP = 'America/Sao_Paulo';
const utc = (iso: string) => new Date(iso);
const iso = (date: Date | null) => date?.toISOString() ?? null;

describe('paridade com a API', () => {
  it.each(cases)('$name', ({ previousDue, timezone, recurrence, after, expected }) => {
    expect(iso(nextOccurrenceAfter(utc(previousDue), timezone, recurrence as IRecurrenceApi, utc(after)))).toBe(expected);
  });
});

describe('summarize', () => {
  it('6 em 6 horas por 7 dias a partir de 23/12 14:00: 28 avisos, último em 30/12 08:00', () => {
    const first = utc('2026-12-23T17:00:00Z');
    const until = resolveUntil(first, SP, 'interval', { type: 'days', days: 7 });
    const summary = summarize(first, SP, { freq: 'interval', everyMinutes: 360, until });
    expect(summary.total).toBe(28);
    expect(iso(summary.last)).toBe('2026-12-30T11:00:00.000Z');
    expect(summary.next.map(iso)).toEqual([
      '2026-12-23T17:00:00.000Z',
      '2026-12-23T23:00:00.000Z',
      '2026-12-24T05:00:00.000Z',
      '2026-12-24T11:00:00.000Z',
    ]);
  });

  it('sem término não tem total nem último', () => {
    const summary = summarize(utc('2026-12-23T17:00:00Z'), SP, { freq: 'daily', anchorTime: '14:00' });
    expect(summary).toMatchObject({ total: null, last: null });
    expect(summary.next).toHaveLength(4);
  });

  it('término antes do primeiro aviso: nenhum', () => {
    expect(summarize(utc('2026-12-23T17:00:00Z'), SP, { freq: 'daily', until: '2026-12-23T03:00:00.000Z' })).toEqual({ next: [], total: 0, last: null });
  });

  it.each<[string, string, string, IRecurrenceApi]>([
    ['faixa', '2026-12-23T17:20:00Z', SP, { freq: 'interval', everyMinutes: 95, window: { start: '08:00', end: '22:00' }, until: '2027-01-20T15:00:00.000Z' }],
    ['faixa com segundos', '2026-12-23T17:20:41Z', SP, { freq: 'interval', everyMinutes: 40, window: { start: '08:00', end: '22:00' }, until: '2027-01-02T03:00:00.000Z' }],
    ['faixa e relógio que adianta', '2026-03-06T14:00:00Z', 'America/New_York', { freq: 'interval', everyMinutes: 60, window: { start: '00:30', end: '23:00' }, until: '2026-03-11T04:00:00.000Z' }],
    ['faixa e relógio que atrasa', '2026-10-31T14:00:00Z', 'America/New_York', { freq: 'interval', everyMinutes: 60, window: { start: '00:30', end: '23:00' }, until: '2026-11-04T04:00:00.000Z' }],
    ['dia todo', '2026-12-23T17:20:00Z', SP, { freq: 'interval', everyMinutes: 50, until: '2026-12-29T17:20:00.000Z' }],
    ['mensal no dia 31', '2027-01-31T12:00:00Z', SP, { freq: 'monthly', anchorDay: 31, anchorTime: '09:00', until: '2027-12-31T12:00:00.000Z' }],
  ])('a conta rápida dá o mesmo que contar um a um: %s', (_name, start, zone, recurrence) => {
    const all = [utc(start)];
    for (let n = nextOccurrenceAfter(all[0]!, zone, recurrence, all[0]!); n; n = nextOccurrenceAfter(n, zone, recurrence, n)) all.push(n);
    const summary = summarize(utc(start), zone, recurrence);
    expect(summary.total).toBe(all.length);
    expect(iso(summary.last)).toBe(iso(all.at(-1)!));
  });

  it('um ano de 15 em 15 minutos com faixa responde na hora', () => {
    const first = utc('2026-12-23T11:00:00Z');
    const started = performance.now();
    const { total } = summarize(first, SP, { freq: 'interval', everyMinutes: 15, window: { start: '08:00', end: '22:00' }, until: '2027-12-23T11:00:00.000Z' });
    expect(total).toBe(365 * 57);
    expect(performance.now() - started).toBeLessThan(500);
  });
});

describe('firstDueFromNow', () => {
  const window = { start: '08:00', end: '22:00' };
  it.each([
    ['sem faixa', '2026-12-23T11:00:07Z', 360, undefined, '2026-12-23T17:00:07.000Z'],
    ['21:30 com faixa vai para 8:00 de amanhã', '2026-12-24T00:30:00Z', 120, window, '2026-12-24T11:00:00.000Z'],
    ['5:00 com faixa vai para 8:00 de hoje', '2026-12-23T08:00:00Z', 120, window, '2026-12-23T11:00:00.000Z'],
    ['10:00 com faixa vai para 12:00', '2026-12-23T13:00:00Z', 120, window, '2026-12-23T15:00:00.000Z'],
  ])('%s', (_name, now, every, faixa, expected) => {
    expect(iso(firstDueFromNow(utc(now), SP, every, faixa))).toBe(expected);
  });
});
