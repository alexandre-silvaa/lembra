import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http as mswHttp, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import type { IReminderApi } from '@/shared/@types/api';
import { renderRoute } from '@/test/render';
import { server } from '@/test/server';

const ana = { id: 'u1', email: 'ana@exemplo.com', timezone: 'America/Sao_Paulo' };
const item = (id: string, status: IReminderApi['status']): IReminderApi => ({
  id,
  title: `Item ${id}`,
  note: null,
  dueAt: '2026-12-10T14:00:00.000Z',
  timezone: 'America/Sao_Paulo',
  recurrence: null,
  status,
});

describe('histórico', () => {
  it('mostra a primeira página, Carregar mais acrescenta a segunda e o botão some no fim', async () => {
    server.use(
      mswHttp.get('/api/me', () => HttpResponse.json(ana)),
      mswHttp.get('/api/reminders', ({ request }) =>
        new URL(request.url).searchParams.get('cursor') === 'c1'
          ? HttpResponse.json({ items: [item('3', 'cancelled')], nextCursor: null })
          : HttpResponse.json({ items: [item('1', 'done'), item('2', 'failed')], nextCursor: 'c1' }),
      ),
    );
    renderRoute('/historico');
    const list = await screen.findByRole('list', { name: 'Histórico' });
    const rows = within(list).getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(within(rows[0]!).getByText('Concluído')).toBeInTheDocument();
    expect(within(rows[1]!).getByText('Não enviado')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Carregar mais' }));
    expect(await within(list).findByText('Item 3')).toBeInTheDocument();
    expect(within(list).getByText('Não concluído')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Carregar mais' })).not.toBeInTheDocument();
  });

  it('vazio mostra "Nada no histórico ainda."', async () => {
    server.use(mswHttp.get('/api/me', () => HttpResponse.json(ana)));
    renderRoute('/historico');
    expect(await screen.findByText('Nada no histórico ainda.')).toBeInTheDocument();
  });

  it('erro mostra o problema e permite tentar de novo', async () => {
    let calls = 0;
    server.use(
      mswHttp.get('/api/me', () => HttpResponse.json(ana)),
      mswHttp.get('/api/reminders', () => {
        calls++;
        return calls <= 2 ? new HttpResponse(null, { status: 500 }) : HttpResponse.json({ items: [item('1', 'done')], nextCursor: null });
      }),
    );
    renderRoute('/historico');
    expect(await screen.findByText('Não foi possível carregar o histórico.', undefined, { timeout: 4000 })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByText('Item 1')).toBeInTheDocument();
  });
});
