import { expect, it } from 'vitest';
import { periodOf } from './periods';

it.each([
  ['2026-12-15T07:59:00Z', 'dawn'], // 04:59 em São Paulo
  ['2026-12-15T08:00:00Z', 'morning'],
  ['2026-12-15T14:59:00Z', 'morning'],
  ['2026-12-15T15:00:00Z', 'afternoon'],
  ['2026-12-15T21:00:00Z', 'night'],
  ['2026-12-16T02:59:00Z', 'night'],
  ['2026-12-16T03:00:00Z', 'dawn'],
])('%s em São Paulo é %s', (iso, period) => {
  expect(periodOf(iso, 'America/Sao_Paulo')).toBe(period);
});
