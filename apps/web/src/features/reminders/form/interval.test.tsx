import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http as mswHttp, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IReminderApi } from '@/shared/@types/api';
import { renderRoute } from '@/test/render';
import { server } from '@/test/server';

const NOW = new Date('2026-12-23T11:00:00Z'); // 08:00 em São Paulo
const saved: IReminderApi = {
  id: 'r1',
  title: 'Remédio',
  note: null,
  dueAt: '2026-12-23T17:00:00.000Z', // 14:00
  timezone: 'America/Sao_Paulo',
  recurrence: { freq: 'interval', everyMinutes: 120, window: { start: '08:00', end: '22:00' }, until: '2026-12-31T03:00:00.000Z' },
  status: 'pending',
};
const INTERVAL_ERROR = 'Escolha de 15 minutos a 24 horas, em número inteiro.';

let sent: Record<string, unknown> | undefined;
let reply: { status: number; message?: string };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  sent = undefined;
  reply = { status: 200 };
  const answer = async ({ request }: { request: Request }) => {
    sent = (await request.json()) as Record<string, unknown>;
    return HttpResponse.json(reply.message ? { message: reply.message } : saved, { status: reply.status });
  };
  server.use(
    mswHttp.get('/api/me', () => HttpResponse.json({ id: 'u1', email: 'ana@exemplo.com', timezone: 'America/Sao_Paulo' })),
    mswHttp.get('/api/reminders', () => HttpResponse.json({ items: [], nextCursor: null })),
    mswHttp.get('/api/reminders/r1', () => HttpResponse.json(saved)),
    mswHttp.post('/api/reminders', answer),
    mswHttp.patch('/api/reminders/r1', answer),
  );
});
afterEach(() => vi.useRealTimers());

const retype = async (field: HTMLElement, value: string) => {
  await userEvent.clear(field);
  if (value) await userEvent.type(field, value);
};
const choose = (name: string) => userEvent.click(screen.getByRole('radio', { name }));
const save = () => userEvent.click(screen.getByRole('button', { name: 'Salvar' }));

async function newReminder(repeats: string) {
  renderRoute('/novo');
  await userEvent.type(await screen.findByLabelText(/^Título/), 'Remédio');
  await userEvent.selectOptions(screen.getByLabelText('Repetição'), repeats);
}

describe('criar com intervalo', () => {
  it('a cada 6 horas, agora, por 7 dias: conta a partir do Salvar, não da abertura da tela', async () => {
    await newReminder('interval');
    expect(screen.getByLabelText('A cada')).toHaveValue('6');
    expect(screen.queryByRole('group', { name: 'Quando' })).not.toBeInTheDocument();
    await choose('Depois de alguns dias');
    expect(screen.getByLabelText('Quantos dias')).toHaveValue('7');
    vi.setSystemTime(new Date('2026-12-23T11:40:00Z')); // 40 minutos com a tela aberta
    await save();
    await screen.findByText('Lembrete criado.');
    expect(sent).toMatchObject({ timezone: 'America/Sao_Paulo', recurrence: { freq: 'interval', everyMinutes: 360, end: { type: 'days', days: 7 } } });
    expect(sent!.recurrence).not.toHaveProperty('window');
    expect(Math.abs(new Date(sent!.dueAt as string).getTime() - new Date('2026-12-23T17:40:00Z').getTime())).toBeLessThan(5000);
  });

  it('a prévia mostra total, primeiro e último; sem término, só os próximos', async () => {
    await newReminder('interval');
    const preview = screen.getByRole('status', { name: 'Prévia dos avisos' });
    expect(preview).toHaveTextContent('Próximos avisos: hoje às 14:00, hoje às 20:00, amanhã às 02:00, amanhã às 08:00.');
    expect(preview).not.toHaveTextContent('último');
    await choose('Depois de alguns dias');
    expect(preview).toHaveTextContent('28 avisos. Primeiro hoje às 14:00, último em 30/12 às 08:00.');
  });

  it.each([
    ['10', 'minutes'],
    ['25', 'hours'],
    ['', 'hours'],
    ['1.5', 'hours'],
  ])('intervalo "%s" %s mostra erro no campo e não envia', async (amount, unit) => {
    await newReminder('interval');
    await userEvent.selectOptions(screen.getByLabelText('Unidade'), unit);
    await retype(screen.getByLabelText('A cada'), amount);
    await save();
    expect(await screen.findByText(INTERVAL_ERROR)).toBeInTheDocument();
    expect(screen.getByLabelText('A cada')).toHaveAccessibleDescription(INTERVAL_ERROR);
    expect(sent).toBeUndefined();
  });

  it('faixa invertida mostra erro; corrigida, vai no corpo', async () => {
    await newReminder('interval');
    await choose('Só em uma faixa');
    const until = screen.getByRole('group', { name: 'Até' });
    await retype(within(until).getByLabelText('Hora'), '07');
    await save();
    expect(await screen.findByText('O início da faixa precisa ser antes do fim.')).toBeInTheDocument();
    expect(sent).toBeUndefined();
    await retype(within(until).getByLabelText('Hora'), '20');
    await save();
    await screen.findByText('Lembrete criado.');
    expect(sent!.recurrence).toEqual({ freq: 'interval', everyMinutes: 360, window: { start: '08:00', end: '20:00' } });
  });

  it('Em um horário mostra Quando e manda o horário escolhido', async () => {
    await newReminder('interval');
    await choose('Em um horário');
    const when = screen.getByRole('group', { name: 'Quando' });
    await userEvent.click(within(when).getByRole('button', { name: 'Amanhã' }));
    await save();
    await screen.findByText('Lembrete criado.');
    expect(sent!.dueAt).toBe('2026-12-24T12:00:00.000Z'); // 9:00, a próxima hora cheia ao abrir
  });

  it('Todo dia também tem término, sem intervalo nem faixa', async () => {
    await newReminder('daily');
    expect(screen.queryByLabelText('A cada')).not.toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'Só em uma faixa' })).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Quando' })).toBeInTheDocument();
    await choose('Depois de alguns dias');
    await retype(screen.getByLabelText('Quantos dias'), '10');
    expect(screen.getByRole('status', { name: 'Prévia dos avisos' })).toHaveTextContent('10 avisos. Primeiro hoje às 09:00, último em 01/01 às 09:00.');
    await save();
    await screen.findByText('Lembrete criado.');
    expect(sent!.recurrence).toEqual({ freq: 'daily', end: { type: 'days', days: 10 } });
  });

  it.each(['0', '366', ''])('término de "%s" dias é recusado', async (days) => {
    await newReminder('daily');
    await choose('Depois de alguns dias');
    await retype(screen.getByLabelText('Quantos dias'), days);
    await save();
    expect(await screen.findByText('Escolha de 1 a 365 dias.')).toBeInTheDocument();
    expect(sent).toBeUndefined();
  });

  it('término em uma data exige a data', async () => {
    await newReminder('daily');
    await choose('Em uma data');
    await save();
    expect(await screen.findByText('Escolha a data do término.')).toBeInTheDocument();
    expect(sent).toBeUndefined();
  });

  it('campo escondido com erro não trava: intervalo inválido e depois "Não repete"', async () => {
    await newReminder('interval');
    await retype(screen.getByLabelText('A cada'), '');
    await userEvent.selectOptions(screen.getByLabelText('Repetição'), 'none');
    expect(screen.queryByRole('status', { name: 'Prévia dos avisos' })).not.toBeInTheDocument();
    await save();
    await screen.findByText('Lembrete criado.');
    expect(sent!.recurrence).toBeNull();
  });
});

describe('editar com intervalo', () => {
  const openEdit = async () => {
    renderRoute('/lembretes/r1/editar');
    await screen.findByDisplayValue('Remédio');
  };

  it('mostra intervalo, faixa e término como data, sem a opção Agora', async () => {
    await openEdit();
    expect(screen.getByLabelText('A cada')).toHaveValue('2');
    expect(screen.getByLabelText('Unidade')).toHaveValue('hours');
    expect(screen.queryByRole('radio', { name: 'Agora' })).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Quando' })).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: 'Até' })).getByLabelText('Hora')).toHaveValue('22');
    expect(screen.getByRole('radio', { name: 'Em uma data' })).toBeChecked();
    expect(screen.getByRole('button', { name: /^Dia:\s*qua\., 30 de dez\.$/ })).toBeInTheDocument();
  });

  it('mudar só o título envia só o título', async () => {
    await openEdit();
    await userEvent.type(screen.getByLabelText(/^Título/), ' da pressão');
    await save();
    await screen.findByText('Lembrete salvo.');
    expect(sent).toEqual({ title: 'Remédio da pressão' });
  });

  it('mudar só o intervalo mantém a faixa e não envia o término', async () => {
    await openEdit();
    await retype(screen.getByLabelText('A cada'), '3');
    await save();
    await screen.findByText('Lembrete salvo.');
    expect(sent).toEqual({ recurrence: { freq: 'interval', everyMinutes: 180, window: { start: '08:00', end: '22:00' } } });
  });

  it('tirar o término envia end: null', async () => {
    await openEdit();
    await choose('Nunca');
    await save();
    await screen.findByText('Lembrete salvo.');
    expect(sent!.recurrence).toMatchObject({ freq: 'interval', everyMinutes: 120, end: null });
  });

  it.each([
    ['O primeiro aviso precisa estar dentro da faixa de horário.', 'Quando'],
    ['O término precisa ser depois do primeiro aviso.', 'Data do término'],
    ['O término pode ser até um ano depois do primeiro aviso.', 'Data do término'],
  ])('422 "%s" aparece em %s', async (message, group) => {
    reply = { status: 422, message };
    await openEdit();
    await retype(screen.getByLabelText('A cada'), '3');
    await save();
    await screen.findByText(message);
    expect(screen.getByRole('group', { name: group })).toHaveAccessibleDescription(message);
  });
});
