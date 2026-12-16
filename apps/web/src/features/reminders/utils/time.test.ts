import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  formatDayLabel,
  formatRelative,
  formatTime,
  isoToLocalInput,
  isPastBeyondTolerance,
  localInputToIso,
} from './time';

afterEach(() => vi.unstubAllEnvs());

describe('localInputToIso', () => {
  it('converte o horário digitado usando o fuso escolhido', () => {
    expect(localInputToIso('2026-12-16T08:00', 'America/Sao_Paulo')).toBe('2026-12-16T11:00:00.000Z');
  });

  it('horário que não existe (relógio adianta) vira o próximo instante válido', () => {
    // 14/03/2027 02:30 não existe em Nova York: o relógio pula de 02:00 para 03:00.
    expect(localInputToIso('2027-03-14T02:30', 'America/New_York')).toBe('2027-03-14T07:30:00.000Z');
  });
});

describe('isoToLocalInput', () => {
  it('desfaz localInputToIso', () => {
    const iso = localInputToIso('2026-12-16T08:00', 'America/Sao_Paulo');
    expect(isoToLocalInput(iso, 'America/Sao_Paulo')).toBe('2026-12-16T08:00');
  });
});

describe('formatTime', () => {
  it('mostra o horário no fuso do lembrete, não no do aparelho', () => {
    vi.stubEnv('TZ', 'Asia/Tokyo');
    expect(formatTime('2026-12-16T11:00:00Z', 'America/Sao_Paulo')).toBe('08:00');
    expect(formatTime('2026-12-16T11:00:00Z', 'Asia/Tokyo')).toBe('20:00');
  });
});

describe('formatDayLabel', () => {
  const now = new Date('2026-12-15T10:00:00Z'); // 07:00 de 15/12 em São Paulo; 19:00 de 15/12 em Tóquio

  it('Hoje e Amanhã seguem o fuso do lembrete (em Tóquio já seria o dia 16)', () => {
    vi.stubEnv('TZ', 'Asia/Tokyo');
    expect(formatDayLabel('2026-12-16T02:30:00Z', 'America/Sao_Paulo', now)).toBe('Hoje'); // 23:30 de 15/12 em SP
    expect(formatDayLabel('2026-12-16T12:00:00Z', 'America/Sao_Paulo', now)).toBe('Amanhã');
  });

  it('outros dias mostram dia da semana e data em português', () => {
    const label = formatDayLabel('2026-12-18T15:00:00Z', 'America/Sao_Paulo', now);
    expect(label).toMatch(/^sex/i);
    expect(label).toContain('18');
  });
});

describe('formatRelative', () => {
  const now = new Date('2026-12-15T10:00:00Z');
  it.each([
    ['2026-12-15T10:42:00Z', 'daqui a 42 minutos'],
    ['2026-12-15T10:01:00Z', 'daqui a 1 minuto'],
    ['2026-12-15T12:00:00Z', 'daqui a 2 horas'],
    ['2026-12-17T10:00:00Z', 'daqui a 2 dias'],
    ['2026-12-15T09:55:00Z', 'há 5 minutos'],
    ['2026-12-15T07:00:00Z', 'há 3 horas'],
    ['2026-12-15T10:00:20Z', 'agora'],
  ])('%s → %s', (iso, expected) => {
    expect(formatRelative(iso, now)).toBe(expected);
  });
});

describe('isPastBeyondTolerance', () => {
  const now = new Date('2026-12-15T10:00:00Z');
  it('tolera 60 segundos, como a API', () => {
    expect(isPastBeyondTolerance('2026-12-15T09:59:01Z', now)).toBe(false);
    expect(isPastBeyondTolerance('2026-12-15T09:58:59Z', now)).toBe(true);
    expect(isPastBeyondTolerance('2026-12-15T10:30:00Z', now)).toBe(false);
  });
});
