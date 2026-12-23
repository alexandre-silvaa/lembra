import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http as mswHttp, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { renderRoute } from '@/test/render';
import { server } from '@/test/server';

const ana = { id: 'u1', email: 'ana@exemplo.com', timezone: 'America/Sao_Paulo' };
const reminder = {
  id: 'r1',
  title: 'Dentista',
  note: null,
  dueAt: '2099-05-01T13:00:00.000Z',
  timezone: 'America/Sao_Paulo',
  recurrence: null,
  status: 'sent', // já avisado: só assim a linha oferece Adiar
};

const asAnonymous = () => server.use(mswHttp.get('/api/me', () => new HttpResponse(null, { status: 401 })));
const asAna = () =>
  server.use(
    mswHttp.get('/api/me', () => HttpResponse.json(ana)),
    mswHttp.get('/api/reminders', () => HttpResponse.json({ items: [reminder], nextCursor: null })),
  );

const SCREENS = [
  ['entrar', '/entrar', false],
  ['cadastro', '/cadastro', false],
  ['início', '/', true],
  ['formulário', '/novo', true],
  ['histórico', '/historico', true],
  ['configurações', '/configuracoes', true],
] as const;

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled])';

describe.each(SCREENS)('tela %s', (_name, path, authed) => {
  const open = async () => {
    (authed ? asAna : asAnonymous)();
    const view = renderRoute(path);
    await screen.findByRole('heading', { level: 1 });
    return view;
  };

  it('tem um h1, todo campo tem label e todo botão e link tem nome acessível', async () => {
    await open();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    for (const field of document.querySelectorAll<HTMLInputElement>('input:not([type=hidden]), select, textarea')) {
      expect(field.labels?.length ?? 0, `campo sem label: ${field.outerHTML}`).toBeGreaterThan(0);
    }
    for (const control of [...screen.getAllByRole('button'), ...screen.queryAllByRole('link')]) {
      expect(control).toHaveAccessibleName();
    }
  });

  it('Tab percorre os controles na ordem visual (a do DOM, sem tabindex positivo)', async () => {
    await open();
    await waitFor(() => {
      expect(document.querySelectorAll(FOCUSABLE).length).toBeGreaterThan(0);
      expect(document.querySelector('[aria-busy="true"]')).toBeNull(); // a lista ainda carregando mudaria os controles no meio do teste
    });
    expect(document.querySelector('[tabindex]:not([tabindex="0"]):not([tabindex="-1"])')).toBeNull();
    const expected = [...document.querySelectorAll<HTMLElement>(FOCUSABLE)];
    const visited: HTMLElement[] = [];
    for (let i = 0; i < expected.length; i++) {
      await userEvent.tab();
      visited.push(document.activeElement as HTMLElement);
    }
    expect(visited).toEqual(expected);
  });
});

describe('Sheet', () => {
  it('Esc fecha a folha de adiar e o foco volta para o botão que a abriu', async () => {
    asAna();
    renderRoute('/');
    const row = (await screen.findAllByText('Dentista')).map((el) => el.closest('li')).find(Boolean)!;
    const opener = within(row).getByRole('button', { name: /Adiar/ });
    await userEvent.click(opener);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });
});
