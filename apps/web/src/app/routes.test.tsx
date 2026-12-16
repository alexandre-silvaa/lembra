import { screen } from '@testing-library/react';
import { http as mswHttp, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { server } from '@/test/server';
import { renderRoute } from '@/test/render';

const ana = { id: 'u1', email: 'ana@exemplo.com', timezone: 'America/Sao_Paulo' };
const asAnonymous = () => server.use(mswHttp.get('/api/me', () => new HttpResponse(null, { status: 401 })));
const asAna = () => server.use(mswHttp.get('/api/me', () => HttpResponse.json(ana)));

describe('rotas', () => {
  it('anônimo em rota protegida vai para /entrar', async () => {
    asAnonymous();
    const { router } = renderRoute('/configuracoes');
    await screen.findByRole('heading', { name: 'Entrar' });
    expect(router.state.location.pathname).toBe('/entrar');
  });

  it('autenticado em /entrar e /cadastro vai para o início', async () => {
    asAna();
    const first = renderRoute('/entrar');
    await screen.findByRole('heading', { name: 'lembra' });
    expect(first.router.state.location.pathname).toBe('/');
    first.unmount();
    const second = renderRoute('/cadastro');
    await screen.findByRole('heading', { name: 'lembra' });
    expect(second.router.state.location.pathname).toBe('/');
  });

  it('enquanto confere a sessão mostra o carregador, não a tela de entrar', () => {
    server.use(mswHttp.get('/api/me', () => new Promise(() => undefined)));
    renderRoute('/');
    expect(screen.getByText('Carregando…')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Entrar' })).not.toBeInTheDocument();
  });

  it('autenticado vê as rotas protegidas', async () => {
    asAna();
    renderRoute('/historico');
    expect(await screen.findByRole('heading', { name: 'Histórico' })).toBeInTheDocument();
  });
});
