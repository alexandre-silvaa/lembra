import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http as mswHttp, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IReminderApi } from '@/shared/@types/api';
import { renderRoute } from '@/test/render';
import { server } from '@/test/server';

const NOW = new Date('2026-12-15T13:00:00Z'); // 10:00 em São Paulo
const ana = { id: 'u1', email: 'ana@exemplo.com', timezone: 'America/Sao_Paulo' };

const make = (id: string, title: string, dueAt: string, extra: Partial<IReminderApi> = {}): IReminderApi => ({
  id,
  title,
  note: null,
  dueAt,
  timezone: 'America/Sao_Paulo',
  recurrence: null,
  status: 'pending',
  ...extra,
});

const fixtures = () => [
  make('r5', 'Pagar boleto', '2026-12-15T11:00:00Z'), // 08:00, já passou
  make('r4', 'Treino', '2026-12-15T12:30:00Z', { status: 'sent' }), // 09:30, já avisado
  make('r1', 'Ligar para o dentista', '2026-12-15T13:42:00Z'), // 10:42
  make('r2', 'Buscar encomenda', '2026-12-15T19:00:00Z'), // 16:00
  make('r3', 'Remédio', '2026-12-16T11:00:00Z', { recurrence: { freq: 'daily' } }), // amanhã 08:00
];

function listServer(items: IReminderApi[]) {
  server.use(
    mswHttp.get('/api/me', () => HttpResponse.json(ana)),
    mswHttp.get('/api/reminders', () => HttpResponse.json({ items, nextCursor: null })),
  );
}

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: NOW }));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('tela inicial', () => {
  it('mostra o próximo lembrete em destaque e os grupos Hoje e Amanhã na ordem do tempo', async () => {
    listServer(fixtures());
    renderRoute('/');

    const next = await screen.findByRole('region', { name: 'Próximo' });
    expect(within(next).getByText('10:42')).toBeInTheDocument();
    expect(within(next).getByText('Ligar para o dentista')).toBeInTheDocument();
    expect(within(next).getByText('daqui a 42 minutos')).toBeInTheDocument();

    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(['Próximo', 'Hoje', 'Amanhã']);

    const today = screen.getByRole('list', { name: 'Hoje' });
    expect(within(today).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      expect.stringContaining('Pagar boleto'),
      expect.stringContaining('Treino'),
      expect.stringContaining('Ligar para o dentista'),
      expect.stringContaining('Buscar encomenda'),
    ]);
  });

  it('marca o que repete, o que já foi avisado e o que está atrasado', async () => {
    listServer(fixtures());
    renderRoute('/');
    const tomorrow = await screen.findByRole('list', { name: 'Amanhã' });
    expect(within(tomorrow).getByLabelText('Repete')).toBeInTheDocument();
    const today = screen.getByRole('list', { name: 'Hoje' });
    const sent = within(today).getByText('Treino').closest('li')!;
    expect(within(sent).getByText('Avisado')).toBeInTheDocument();
    const late = within(today).getByText('Pagar boleto').closest('li')!;
    expect(within(late).getByText('Atrasado')).toBeInTheDocument();
  });

  it('lembrete adiado mostra até quando', async () => {
    listServer([make('r1', 'Remédio', '2026-12-15T11:00:00Z', { notifyAt: '2026-12-15T13:40:00Z' })]);
    renderRoute('/');
    expect(await screen.findByText('Adiado até 10:40')).toBeInTheDocument();
  });

  it('concluir desata o nó, o item some antes da resposta e o aviso diz Concluído', async () => {
    listServer(fixtures());
    server.use(
      mswHttp.post('/api/reminders/r2/complete', async () => {
        await delay(300);
        return HttpResponse.json(make('r2', 'Buscar encomenda', '2026-12-15T19:00:00Z', { status: 'done' }));
      }),
    );
    renderRoute('/');
    const row = (await screen.findByText('Buscar encomenda')).closest('li')!;
    await userEvent.click(within(row).getByRole('button', { name: /Concluir/ }));
    expect(row).toHaveClass('desatando');

    await waitFor(() => expect(screen.queryByText('Buscar encomenda')).not.toBeInTheDocument());
    expect(await screen.findByText('Concluído.')).toBeInTheDocument();
  });

  it('com movimento reduzido não aplica a animação do nó', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
    listServer(fixtures());
    server.use(mswHttp.post('/api/reminders/r2/complete', () => HttpResponse.json(make('r2', 'x', '2026-12-15T19:00:00Z'))));
    renderRoute('/');
    const row = (await screen.findByText('Buscar encomenda')).closest('li')!;
    await userEvent.click(within(row).getByRole('button', { name: /Concluir/ }));
    expect(row).not.toHaveClass('desatando');
  });

  it('Adiar só aparece no que já venceu ou foi avisado; lembrete futuro não pode ser antecipado', async () => {
    listServer(fixtures());
    renderRoute('/');
    const rowOf = async (title: string) => (await screen.findByText(title)).closest('li')!;
    expect(within(await rowOf('Buscar encomenda')).queryByRole('button', { name: /Adiar/ })).not.toBeInTheDocument();
    expect(within(await rowOf('Remédio')).queryByRole('button', { name: /Adiar/ })).not.toBeInTheDocument();
    expect(within(await rowOf('Pagar boleto')).getByRole('button', { name: /Adiar/ })).toBeInTheDocument(); // atrasado
    expect(within(await rowOf('Treino')).getByRole('button', { name: /Adiar/ })).toBeInTheDocument(); // já avisado
  });

  it('Adiar abre a folha, adia pela opção escolhida e avisa Adiado.', async () => {
    listServer(fixtures());
    let minutes: number | undefined;
    server.use(
      mswHttp.post('/api/reminders/r4/snooze', async ({ request }) => {
        minutes = ((await request.json()) as { minutes: number }).minutes;
        return HttpResponse.json(make('r4', 'Treino', '2026-12-15T12:30:00Z'));
      }),
    );
    renderRoute('/');
    const row = (await screen.findByText('Treino')).closest('li')!;
    await userEvent.click(within(row).getByRole('button', { name: /Adiar/ }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '30 min' }));
    expect(await screen.findByText('Adiado.')).toBeInTheDocument();
    expect(minutes).toBe(30);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('lista vazia mostra o convite do spec', async () => {
    listServer([]);
    renderRoute('/');
    expect(await screen.findByText('Nenhum lembrete por aqui. Toque em + para criar o primeiro.')).toBeInTheDocument();
  });

  it('erro ao carregar mostra o problema e Tentar de novo refaz a chamada', async () => {
    let calls = 0;
    server.use(
      mswHttp.get('/api/me', () => HttpResponse.json(ana)),
      mswHttp.get('/api/reminders', () => {
        calls++;
        return calls <= 2 ? new HttpResponse(null, { status: 500 }) : HttpResponse.json({ items: fixtures(), nextCursor: null });
      }),
    );
    renderRoute('/');
    // a 1ª falha é repetida pelo cliente após 1 s; só então a tela mostra o erro
    expect(await screen.findByText('Não foi possível carregar os lembretes.', undefined, { timeout: 4000 })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByRole('region', { name: 'Próximo' })).toBeInTheDocument();
  });

  it('sem conexão mostra a faixa e desativa o Novo lembrete', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    listServer(fixtures());
    renderRoute('/');
    expect(await screen.findByText('Sem conexão. Mostrando o que está salvo neste aparelho.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Novo lembrete' })).toBeDisabled();
  });

  it('título longo (200 emojis) trunca na linha e mantém o texto completo acessível', async () => {
    const long = '🦷'.repeat(200);
    listServer([make('r1', long, '2026-12-15T19:00:00Z')]);
    renderRoute('/');
    const items = await screen.findAllByTitle(long);
    expect(items.length).toBeGreaterThan(0);
    expect(items[0]).toHaveClass('truncate');
  });

  it('tem atalhos para o histórico e para as configurações', async () => {
    listServer(fixtures());
    renderRoute('/');
    expect(await screen.findByRole('link', { name: 'Histórico' })).toHaveAttribute('href', '/historico');
    expect(screen.getByRole('link', { name: 'Configurações' })).toHaveAttribute('href', '/configuracoes');
  });
});
