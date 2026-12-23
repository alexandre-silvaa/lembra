import { describe, expect, it } from 'vitest';
import { assignLanes, layoutRuler, rulerHours } from './ruler';

const HOUR = 3_600_000;
const at = (hour: number) => hour * HOUR;
const box = { start: at(10), end: at(20), size: 400, card: 56 };

describe('layoutRuler', () => {
  it('a posição é proporcional ao tempo', () => {
    const [a, b] = layoutRuler([{ id: 'a', at: at(12) }, { id: 'b', at: at(15) }], box);
    expect([a!.offset, b!.offset]).toEqual([80, 200]);
  });

  it('no mesmo minuto não se sobrepõem, e cada um mantém a âncora no horário real', () => {
    const [a, b, c] = layoutRuler([{ id: 'a', at: at(12) }, { id: 'b', at: at(12) }, { id: 'c', at: at(12.5) }], box);
    expect(b!.offset - a!.offset).toBeGreaterThanOrEqual(56);
    expect(c!.offset - b!.offset).toBeGreaterThanOrEqual(56);
    expect([a!.anchor, b!.anchor, c!.anchor]).toEqual([80, 80, 100]);
  });
});

describe('assignLanes', () => {
  it('próximos vão para faixas diferentes; distantes voltam para a primeira', () => {
    const lanes = assignLanes([{ id: 'a', at: at(12) }, { id: 'b', at: at(13) }, { id: 'c', at: at(19) }], { ...box, size: 600, card: 236 });
    expect(lanes.map((l) => l.lane)).toEqual([0, 1, 0]);
  });
});

describe('rulerHours', () => {
  it('vai da hora atual até depois do último, com marcas de hora cheia no fuso pedido', () => {
    const { start, end, marks } = rulerHours(new Date('2026-12-15T13:20:00Z'), [new Date('2026-12-15T19:00:00Z').getTime()], 'America/Sao_Paulo');
    expect(new Date(start).toISOString()).toBe('2026-12-15T13:00:00.000Z');
    expect(new Date(end).toISOString()).toBe('2026-12-15T20:00:00.000Z');
    expect(marks[0]!.label).toBe('10h');
  });
});
