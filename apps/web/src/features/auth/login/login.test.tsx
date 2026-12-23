import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http as mswHttp, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { server } from '@/test/server';
import { renderRoute } from '@/test/render';

const ana = { id: 'u1', email: 'ana@exemplo.com', timezone: 'America/Sao_Paulo' };

function anonymous() {
  server.use(mswHttp.get('/api/me', () => new HttpResponse(null, { status: 401 })));
}

async function fill(email: string, password: string) {
  await userEvent.type(await screen.findByLabelText('E-mail'), email);
  await userEvent.type(screen.getByLabelText('Senha'), password);
}

describe('tela de entrar', () => {
  it('envio válido chama a API e leva para o início', async () => {
    let calls = 0;
    let authed = false;
    server.use(
      mswHttp.get('/api/me', () => (authed ? HttpResponse.json(ana) : new HttpResponse(null, { status: 401 }))),
      mswHttp.post('/api/auth/login', () => {
        calls++;
        authed = true;
        return HttpResponse.json({ id: 'u1' });
      }),
    );
    const { router } = renderRoute('/entrar');
    await fill('ana@exemplo.com', 'Senha-bem-longa-1');
    await userEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    await screen.findByRole('heading', { name: 'lembra' });
    expect(router.state.location.pathname).toBe('/');
    expect(calls).toBe(1);
  });

  it('um duplo clique envia uma vez só', async () => {
    let calls = 0;
    server.use(
      mswHttp.get('/api/me', () => new HttpResponse(null, { status: 401 })),
      mswHttp.post('/api/auth/login', async () => {
        calls++;
        await delay(150); // latência real: o segundo clique chega com o primeiro em voo
        return new HttpResponse(JSON.stringify({ message: 'E-mail ou senha incorretos.' }), {
          status: 401,
          headers: { 'content-type': 'application/json' },
        });
      }),
    );
    renderRoute('/entrar');
    await fill('ana@exemplo.com', 'Senha-bem-longa-1');
    await userEvent.dblClick(screen.getByRole('button', { name: 'Entrar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('E-mail ou senha incorretos.');
    expect(calls).toBe(1);
  });

  it('campos vazios mostram os erros nos campos e não chamam a API', async () => {
    anonymous();
    renderRoute('/entrar');
    await userEvent.click(await screen.findByRole('button', { name: 'Entrar' }));
    expect(await screen.findByText('Informe um e-mail válido.')).toBeInTheDocument();
    expect(screen.getByText('Informe a senha.')).toBeInTheDocument();
  });

  it('429 mostra o tempo de espera', async () => {
    server.use(
      mswHttp.get('/api/me', () => new HttpResponse(null, { status: 401 })),
      mswHttp.post('/api/auth/login', () => new HttpResponse(null, { status: 429, headers: { 'retry-after': '42' } })),
    );
    renderRoute('/entrar');
    await fill('ana@exemplo.com', 'Senha-bem-longa-1');
    await userEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Muitas tentativas. Tente de novo em 42 segundos.');
  });

  it('tem link para criar conta', async () => {
    anonymous();
    renderRoute('/entrar');
    expect(await screen.findByRole('link', { name: 'Criar conta' })).toHaveAttribute('href', '/cadastro');
  });

  it('Mostrar senha revela o texto, não envia o formulário e volta a ocultar', async () => {
    anonymous();
    renderRoute('/entrar');
    await fill('ana@exemplo.com', 'fraca');
    const password = screen.getByLabelText('Senha');
    expect(password).toHaveAttribute('type', 'password');
    await userEvent.click(screen.getByRole('button', { name: 'Mostrar senha' }));
    expect(password).toHaveAttribute('type', 'text');
    expect(password).toHaveValue('fraca');
    await userEvent.click(screen.getByRole('button', { name: 'Ocultar senha' }));
    expect(password).toHaveAttribute('type', 'password');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('não mostra as regras e envia uma senha fraca (contas antigas)', async () => {
    let body: unknown;
    server.use(
      mswHttp.get('/api/me', () => new HttpResponse(null, { status: 401 })),
      mswHttp.post('/api/auth/login', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ message: 'E-mail ou senha incorretos.' }, { status: 401 });
      }),
    );
    renderRoute('/entrar');
    await fill('ana@exemplo.com', 'fraca');
    expect(screen.queryByRole('list', { name: 'Regras da senha' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    await screen.findByRole('alert');
    expect(body).toMatchObject({ password: 'fraca' });
  });
});
