import { describe, expect, it } from 'vitest';
import { buildMonth, moveDay } from './utils';

describe('buildMonth', () => {
  it('fevereiro de 2028 tem 29 dias', () => {
    expect(buildMonth(2028, 2).flat().filter(Boolean)).toHaveLength(29);
  });
  it('dezembro de 2026 começa na terça, com a semana começando no domingo', () => {
    const weeks = buildMonth(2026, 12);
    expect(weeks[0]).toEqual([null, null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05']);
    expect(weeks.every((week) => week.length === 7)).toBe(true);
  });
});

it.each([
  ['ArrowRight', '2026-12-31', '2027-01-01'],
  ['ArrowLeft', '2026-12-23', '2026-12-22'],
  ['ArrowDown', '2026-12-23', '2026-12-30'],
  ['ArrowUp', '2026-12-23', '2026-12-16'],
  ['Home', '2026-12-23', '2026-12-20'],
  ['End', '2026-12-23', '2026-12-26'],
  ['Home', '2026-12-20', '2026-12-20'],
  ['PageDown', '2027-01-31', '2027-02-28'],
  ['PageUp', '2027-01-15', '2026-12-15'],
  ['a', '2027-01-15', null],
])('moveDay: %s em %s vai para %s', (key, from, to) => {
  expect(moveDay(from, key)).toBe(to);
});
