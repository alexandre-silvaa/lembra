import { describe, expect, it } from 'vitest';
import type { IRecurrenceApi } from '@/shared/@types/api';
import { describeRecurrence } from './recurrence';

const zone = 'America/Sao_Paulo';
describe('describeRecurrence', () => {
  it.each<[IRecurrenceApi, string]>([
    [{ freq: 'daily' }, 'Todo dia'],
    [{ freq: 'interval', everyMinutes: 360 }, 'A cada 6 horas'],
    [{ freq: 'interval', everyMinutes: 60 }, 'A cada 1 hora'],
    [{ freq: 'interval', everyMinutes: 90 }, 'A cada 90 minutos'],
    [{ freq: 'interval', everyMinutes: 360, until: '2026-12-30T17:00:00.000Z' }, 'A cada 6 horas, até 30/12'],
    [{ freq: 'interval', everyMinutes: 360, until: '2026-12-25T03:00:00.000Z' }, 'A cada 6 horas, até 24/12'],
    // o término é exclusivo: 10 dias a partir do dia 23 às 8:00 acaba no dia 1º, não no dia 2
    [{ freq: 'daily', anchorTime: '08:00', until: '2027-01-02T11:00:00.000Z' }, 'Todo dia, até 01/01'],
    [{ freq: 'interval', everyMinutes: 120, window: { start: '08:00', end: '22:00' } }, 'A cada 2 horas, das 8:00 às 22:00'],
  ])('%j: %s', (recurrence, text) => {
    expect(describeRecurrence(recurrence, zone)).toBe(text);
  });
});
