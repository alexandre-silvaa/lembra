import { describe, expect, it } from 'vitest';
import type { IReminderApi } from '@/shared/@types/api';
import { groupByDay, pickNext } from './group';

const now = new Date('2026-12-15T10:00:00Z'); // 07:00 em São Paulo

const make = (id: string, dueAt: string, status: IReminderApi['status'] = 'pending'): IReminderApi => ({
  id,
  title: id,
  note: null,
  dueAt,
  timezone: 'America/Sao_Paulo',
  recurrence: null,
  status,
});

describe('groupByDay', () => {
  it('agrupa em Hoje e Amanhã, em ordem do tempo, mesmo com a entrada embaralhada', () => {
    const items = [
      make('c', '2026-12-16T12:00:00Z'),
      make('a', '2026-12-15T14:00:00Z'),
      make('b', '2026-12-15T22:00:00Z'),
    ];
    const groups = groupByDay(items, now);
    expect(groups.map((g) => g.label)).toEqual(['Hoje', 'Amanhã']);
    expect(groups[0]!.items.map((i) => i.id)).toEqual(['a', 'b']);
    expect(groups[1]!.items.map((i) => i.id)).toEqual(['c']);
  });

  it('lista vazia não gera grupos', () => {
    expect(groupByDay([], now)).toEqual([]);
  });
});

describe('pickNext', () => {
  it('é o primeiro pendente que ainda não venceu', () => {
    const items = [make('velho', '2026-12-15T08:00:00Z'), make('proximo', '2026-12-15T11:00:00Z'), make('depois', '2026-12-16T11:00:00Z')];
    expect(pickNext(items, now)?.id).toBe('proximo');
  });

  it('com todos atrasados, devolve o mais atrasado', () => {
    const items = [make('b', '2026-12-15T09:00:00Z'), make('a', '2026-12-14T09:00:00Z')];
    expect(pickNext(items, now)?.id).toBe('a');
  });

  it('ignora os já avisados (sent) e devolve null sem pendentes', () => {
    expect(pickNext([make('x', '2026-12-15T11:00:00Z', 'sent')], now)).toBeNull();
    expect(pickNext([], now)).toBeNull();
  });
});
