import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http as mswHttp, HttpResponse } from 'msw';
import { DateTime } from 'luxon';
import { describe, expect, it } from 'vitest';
import type { IReminderApi } from '@/shared/@types/api';
import { renderRoute } from '@/test/render';
import { server } from '@/test/server';
import { localInputToIso } from '../utils/time';

const ana = { id: 'u1', email: 'ana@exemplo.com', timezone: 'America/Sao_Paulo' };
const WHEN = '2099-05-01T10:00';
const TOMORROW = DateTime.now().setZone('America/Sao_Paulo').plus({ days: 1 }).toISODate()!;
const saved: IReminderApi = {
  id: 'r1',
  title: 'Dentista',
  note: null,
  dueAt: localInputToIso(WHEN, 'America/Sao_Paulo'),
  timezone: 'America/Sao_Paulo',
  recurrence: { freq: 'weekly' },
  status: 'pending',
};

const asAna = () => server.use(mswHttp.get('/api/me', () => HttpResponse.json(ana)));

async function pickTomorrowAt10() {
  await userEvent.click(screen.getByRole('button', { name: 'Amanhã' }));
  for (const [label, value] of [['Hora', '10'], ['Minuto', '00']] as const) {
    await userEvent.clear(screen.getByLabelText(label));
    await userEvent.type(screen.getByLabelText(label), value);
  }
}

async function fillBasics(title = 'Dentista') {
  await userEvent.type(await screen.findByLabelText(/^Título/), title);
  await pickTomorrowAt10();
}

describe('criar lembrete', () => {
  it('envia dueAt convertido pelo fuso, recurrence null, volta para / e avisa', async () => {
    asAna();
    let body: unknown;
    server.use(
      mswHttp.post('/api/reminders', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(saved, { status: 201 });
      }),
    );
    const { router } = renderRoute('/novo');
    await fillBasics();
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByText('Lembrete criado.')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/');
    expect(body).toEqual({
      title: 'Dentista',
      dueAt: `${TOMORROW}T13:00:00.000Z`,
      timezone: 'America/Sao_Paulo',
      recurrence: null,
    });
  });

  it('duplo clique em Salvar envia uma só vez e o botão fica em carregamento', async () => {
    asAna();
    let posts = 0;
    server.use(
      mswHttp.post('/api/reminders', async () => {
        posts++;
        await delay(200);
        return HttpResponse.json(saved, { status: 201 });
      }),
    );
    renderRoute('/novo');
    await fillBasics();
    const save = screen.getByRole('button', { name: 'Salvar' });
    await userEvent.dblClick(save);
    // dois envios no mesmo instante (Enter repetido), antes de o botão sequer desabilitar
    const form = save.closest('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    await waitFor(() => expect(save).toHaveAttribute('aria-busy', 'true'));
    await screen.findByText('Lembrete criado.');
    expect(posts).toBe(1);
  });

  it('o erro 422 da API (horário no passado) aparece no campo de horário', async () => {
    asAna();
    server.use(
      mswHttp.post('/api/reminders', () =>
        HttpResponse.json({ message: 'Escolha um horário que ainda não passou.' }, { status: 422 }),
      ),
    );
    renderRoute('/novo');
    await fillBasics();
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByText('Escolha um horário que ainda não passou.')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Quando' })).toHaveAccessibleDescription('Escolha um horário que ainda não passou.');
  });

  it('erro de rede mostra o aviso de salvar e mantém o que foi digitado', async () => {
    asAna();
    server.use(mswHttp.post('/api/reminders', () => HttpResponse.error()));
    const { router } = renderRoute('/novo');
    await fillBasics('Remédio 💊');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(
      await screen.findByText('Não foi possível salvar. Verifique a conexão e tente de novo.'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/^Título/)).toHaveValue('Remédio 💊');
    expect(router.state.location.pathname).toBe('/novo');
  });

  it('título de 201 caracteres é recusado antes de ir à API; o contador conta emoji como um', async () => {
    asAna();
    let posts = 0;
    server.use(mswHttp.post('/api/reminders', () => (posts++, HttpResponse.json(saved, { status: 201 }))));
    renderRoute('/novo');
    const title = await screen.findByLabelText(/^Título/);
    fireEvent.change(title, { target: { value: '🦷'.repeat(201) } });
    await pickTomorrowAt10();
    expect(screen.getByText('201/200')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByText('O título pode ter até 200 caracteres.')).toBeInTheDocument();
    expect(posts).toBe(0);
  });

  it('mostra o fuso do usuário e permite alterar', async () => {
    asAna();
    renderRoute('/novo');
    expect(await screen.findByText('Fuso: America/Sao_Paulo')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Alterar' }));
    await userEvent.selectOptions(screen.getByLabelText('Fuso'), 'Asia/Tokyo');
    expect(screen.getByText('Fuso: Asia/Tokyo')).toBeInTheDocument();
  });
});

describe('voltar para a lista depois de salvar', () => {
  it('a lista já volta atualizada, sem mostrar a versão antiga primeiro', async () => {
    let items: IReminderApi[] = [{ ...saved, id: 'a', title: 'Antigo', recurrence: null }];
    server.use(
      mswHttp.get('/api/me', () => HttpResponse.json(ana)),
      mswHttp.get('/api/reminders', () => HttpResponse.json({ items, nextCursor: null })),
      mswHttp.post('/api/reminders', async () => {
        const created = { ...saved, id: 'b', title: 'Dentista', recurrence: null };
        items = [...items, created];
        return HttpResponse.json(created, { status: 201 });
      }),
    );
    renderRoute('/');
    await screen.findAllByText('Antigo');
    await userEvent.click(screen.getByRole('button', { name: 'Novo lembrete' }));
    await fillBasics();
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await screen.findByRole('heading', { name: 'lembra' }); // já de volta à tela inicial
    // síncrono de propósito: o novo item precisa estar lá assim que a lista volta
    expect(screen.getAllByText('Dentista').length).toBeGreaterThan(0);
  });
});

describe('editar lembrete', () => {
  const editServer = () => {
    asAna();
    server.use(mswHttp.get('/api/reminders/r1', () => HttpResponse.json(saved)));
  };

  it('vem preenchido, inclusive a recorrência, e o PATCH leva só o que mudou', async () => {
    editServer();
    let body: unknown;
    server.use(
      mswHttp.patch('/api/reminders/r1', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ ...saved, title: 'Dentista (retorno)' });
      }),
    );
    renderRoute('/lembretes/r1/editar');
    const title = await screen.findByDisplayValue('Dentista');
    expect(screen.getByRole('button', { name: /^Dia:\s*sex\., 1 de mai\. de 2099$/ })).toBeInTheDocument();
    expect(screen.getByLabelText('Hora')).toHaveValue('10');
    expect(screen.getByLabelText('Repetição')).toHaveValue('weekly');
    await userEvent.type(title, ' (retorno)');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByText('Lembrete salvo.')).toBeInTheDocument();
    expect(body).toEqual({ title: 'Dentista (retorno)' });
  });

  it('Excluir abre o diálogo e só chama DELETE depois de confirmar', async () => {
    editServer();
    let deletes = 0;
    server.use(mswHttp.delete('/api/reminders/r1', () => (deletes++, new HttpResponse(null, { status: 204 }))));
    const { router } = renderRoute('/lembretes/r1/editar');
    await screen.findByDisplayValue('Dentista');
    await userEvent.click(screen.getByRole('button', { name: 'Excluir' }));
    expect(screen.getByText(/Excluir este lembrete\? Não dá para desfazer\./)).toBeInTheDocument();
    expect(screen.getByText(/A repetição também termina\./)).toBeInTheDocument(); // o lembrete repete (semanal)
    expect(deletes).toBe(0);
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Excluir' }));
    await screen.findByText('Excluído.');
    expect(deletes).toBe(1);
    expect(router.state.location.pathname).toBe('/');
  });
});
