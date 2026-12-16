import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SnoozeSheet from './snooze-sheet';

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-16T01:00:00Z') })); // 22:00 em São Paulo
afterEach(() => vi.useRealTimers());

const open = (timezone = 'America/Sao_Paulo') => {
  const onPick = vi.fn();
  render(<SnoozeSheet open timezone={timezone} onPick={onPick} onClose={() => undefined} />);
  return onPick;
};

describe('SnoozeSheet', () => {
  it.each([
    ['10 min', 10],
    ['30 min', 30],
    ['1 h', 60],
  ])('"%s" adia %i minutos', async (label, minutes) => {
    const onPick = open();
    await userEvent.click(screen.getByRole('button', { name: label }));
    expect(onPick).toHaveBeenCalledWith(minutes);
  });

  it('"Amanhã às 9:00" é o próximo 09:00 do fuso do lembrete e nunca passa de 1440', async () => {
    const onPick = open('America/Sao_Paulo'); // 22:00 → 09:00 = 11 h
    await userEvent.click(screen.getByRole('button', { name: 'Amanhã às 9:00' }));
    expect(onPick).toHaveBeenCalledWith(11 * 60);
  });

  it('usa o fuso do lembrete, não o do aparelho', async () => {
    const onPick = open('Asia/Tokyo'); // 10:00 em Tóquio → próximo 09:00 é amanhã, 23 h depois
    await userEvent.click(screen.getByRole('button', { name: 'Amanhã às 9:00' }));
    expect(onPick).toHaveBeenCalledWith(23 * 60);
  });

  it('antes das 9:00 o próximo 09:00 é hoje e o rótulo diz Hoje', async () => {
    vi.setSystemTime(new Date('2026-12-16T09:00:00Z')); // 06:00 em São Paulo
    const onPick = open();
    await userEvent.click(screen.getByRole('button', { name: 'Hoje às 9:00' }));
    expect(onPick).toHaveBeenCalledWith(3 * 60);
  });

  it('tem Cancelar, para sair sem adiar', async () => {
    const onClose = vi.fn();
    render(<SnoozeSheet open timezone='America/Sao_Paulo' onPick={() => undefined} onClose={onClose} />);
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});
