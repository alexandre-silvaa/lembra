import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import DateTimeField, { TimeField } from './index';

// Já é dia 24 em UTC, mas ainda 23 (23:30) em São Paulo.
beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-24T02:30:00Z') }));
afterEach(() => vi.useRealTimers());

function setup(initial = '2026-12-28T10:00', mode?: 'date') {
  const onChange = vi.fn();
  function Harness() {
    const [value, setValue] = useState(initial);
    return (
      <DateTimeField
        label="Quando"
        value={value}
        mode={mode}
        timezone="America/Sao_Paulo"
        onChange={(next) => {
          onChange(next);
          setValue(next);
        }}
      />
    );
  }
  render(<Harness />);
  return onChange;
}
const openCalendar = async () => {
  await userEvent.click(screen.getByRole('button', { name: /^Dia:/ }));
  return screen.getByRole('dialog');
};
const day = (name: string) => screen.getByRole('gridcell', { name });

describe('DateTimeField', () => {
  it('Hoje e Amanhã seguem o fuso do lembrete e mantêm a hora', async () => {
    const onChange = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Hoje' }));
    expect(onChange).toHaveBeenLastCalledWith('2026-12-23T10:00');
    expect(screen.getByRole('button', { name: 'Hoje' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Amanhã' }));
    expect(onChange).toHaveBeenLastCalledWith('2026-12-24T10:00');
  });

  it('o calendário abre no dia escolhido, com nome completo, e não deixa escolher o passado', async () => {
    const onChange = setup('2026-12-23T10:00');
    await openCalendar();
    const chosen = day('quarta-feira, 23 de dezembro de 2026');
    expect(chosen).toHaveAttribute('aria-selected', 'true');
    expect(chosen).toHaveFocus();
    const past = day('terça-feira, 22 de dezembro de 2026');
    expect(past).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(past);
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mês anterior' })).toBeDisabled();
  });

  it('teclado: setas, Page Down e Enter escolhem o dia, fecham e devolvem o foco', async () => {
    const onChange = setup('2026-12-28T10:00');
    await openCalendar();
    await userEvent.keyboard('{ArrowRight}{ArrowDown}');
    expect(day('terça-feira, 5 de janeiro de 2027')).toHaveFocus();
    await userEvent.keyboard('{PageDown}{Enter}');
    expect(onChange).toHaveBeenLastCalledWith('2027-02-05T10:00');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Dia:/ })).toHaveFocus();
  });

  it('só um dia fica no caminho do Tab, e o Tab não sai do diálogo', async () => {
    setup();
    const dialog = await openCalendar();
    expect(within(dialog).getAllByRole('gridcell').filter((cell) => cell.tabIndex === 0)).toHaveLength(1);
    for (let i = 0; i < 6; i++) {
      await userEvent.tab();
      expect(dialog).toContainElement(document.activeElement as HTMLElement);
    }
  });

  it('Próximo mês troca o mês sem tirar o foco do botão', async () => {
    setup();
    await openCalendar();
    const next = screen.getByRole('button', { name: 'Próximo mês' });
    await userEvent.click(next);
    expect(screen.getByRole('grid', { name: 'janeiro de 2027' })).toBeInTheDocument();
    expect(next).toHaveFocus();
  });

  it('Esc fecha sem mudar e devolve o foco', async () => {
    const onChange = setup();
    await openCalendar();
    await userEvent.keyboard('{ArrowRight}{Escape}');
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /^Dia:/ })).toHaveFocus();
  });

  it('digitar 9 e 5 resulta em 09:05; hora 24 e minuto 60 são recusados', async () => {
    const onChange = setup();
    const [hour, minute] = [screen.getByLabelText('Hora'), screen.getByLabelText('Minuto')];
    await userEvent.clear(hour);
    expect(onChange).toHaveBeenLastCalledWith('2026-12-28T'); // incompleto: a validação do formulário avisa
    await userEvent.type(hour, '9');
    await userEvent.clear(minute);
    await userEvent.type(minute, '5');
    await userEvent.tab();
    expect(onChange).toHaveBeenLastCalledWith('2026-12-28T09:05');
    expect(hour).toHaveValue('09');
    expect(minute).toHaveValue('05');

    await userEvent.clear(hour);
    await userEvent.type(hour, '24');
    expect(hour).toHaveValue('2');
    await userEvent.clear(minute);
    await userEvent.type(minute, '60');
    expect(minute).toHaveValue('6');
    await userEvent.type(minute, 'a');
    expect(minute).toHaveValue('6');
  });

  it('só data: sem hora, e o valor é YYYY-MM-DD', async () => {
    const onChange = setup('2026-12-28', 'date');
    expect(screen.queryByLabelText('Hora')).not.toBeInTheDocument();
    await openCalendar();
    await userEvent.keyboard('{ArrowRight}{Enter}');
    expect(onChange).toHaveBeenLastCalledWith('2026-12-29');
  });
});

it('TimeField tem nome pelo rótulo e mostra o erro ligado aos campos', () => {
  render(<TimeField label="Das" value="08:00" onChange={() => undefined} error="Hora inválida." />);
  const group = screen.getByRole('group', { name: 'Das' });
  expect(within(group).getByLabelText('Hora')).toHaveValue('08');
  expect(within(group).getByLabelText('Hora')).toHaveAccessibleDescription('Hora inválida.');
});
