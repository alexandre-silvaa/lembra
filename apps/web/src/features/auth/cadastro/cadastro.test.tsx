import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http as mswHttp, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { server } from '@/test/server';
import { renderRoute } from '@/test/render';

const ana = { id: 'u1', email: 'ana@exemplo.com', timezone: 'America/Sao_Paulo' };

async function fill(password: string, confirm: string) {
  await userEvent.type(await screen.findByLabelText('E-mail'), 'ana@exemplo.com');
  await userEvent.type(screen.getByLabelText('Senha'), password);
  await userEvent.type(screen.getByLabelText('Confirme a senha'), confirm);
}

describe('tela de cadastro', () => {
  it('envia o fuso do aparelho, abre a sessão e vai para o início', async () => {
    let body: unknown;
    let authed = false;
    server.use(
      mswHttp.get('/api/me', () => (authed ? HttpResponse.json(ana) : new HttpResponse(null, { status: 401 }))),
      mswHttp.post('/api/auth/register', async ({ request }) => {
        body = await request.json();
        authed = true;
        return HttpResponse.json(ana, { status: 201 });
      }),
    );
    renderRoute('/cadastro');
    await fill('Senha-bem-longa-1', 'Senha-bem-longa-1');
    await userEvent.click(screen.getByRole('button', { name: 'Criar conta' }));
    await screen.findByRole('heading', { name: 'lembra' });
    expect(body).toMatchObject({ email: 'ana@exemplo.com', password: 'Senha-bem-longa-1' });
    expect((body as { timezone: string }).timezone).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone);
  });

  it('senha curta e confirmação diferente mostram erro no campo', async () => {
    server.use(mswHttp.get('/api/me', () => new HttpResponse(null, { status: 401 })));
    renderRoute('/cadastro');
    await fill('Senha-1', 'outra');
    await userEvent.click(screen.getByRole('button', { name: 'Criar conta' }));
    expect(await screen.findByText('A senha precisa de pelo menos 10 caracteres.')).toBeInTheDocument();
    expect(screen.getByText('As senhas não conferem.')).toBeInTheDocument();
  });

  it('409 mostra a mensagem da API', async () => {
    server.use(
      mswHttp.get('/api/me', () => new HttpResponse(null, { status: 401 })),
      mswHttp.post('/api/auth/register', () =>
        HttpResponse.json({ message: 'Este e-mail já tem cadastro.' }, { status: 409 }),
      ),
    );
    renderRoute('/cadastro');
    await fill('Senha-bem-longa-1', 'Senha-bem-longa-1');
    await userEvent.click(screen.getByRole('button', { name: 'Criar conta' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Este e-mail já tem cadastro.');
  });

  it('marca cada regra da senha enquanto a pessoa digita, com texto além da cor', async () => {
    server.use(mswHttp.get('/api/me', () => new HttpResponse(null, { status: 401 })));
    renderRoute('/cadastro');
    const password = await screen.findByLabelText('Senha');
    const rule = (name: string) => within(screen.getByRole('list', { name: 'Regras da senha' })).getByText(name).closest('li')!;
    expect(rule('Letra maiúscula')).toHaveTextContent('falta');
    await userEvent.type(password, 'Ab');
    expect(rule('Letra maiúscula')).toHaveTextContent('cumprida');
    expect(rule('Letra minúscula')).toHaveTextContent('cumprida');
    expect(rule('Número')).toHaveTextContent('falta');
  });

  it('senha sem número não é enviada e o campo explica', async () => {
    let calls = 0;
    server.use(
      mswHttp.get('/api/me', () => new HttpResponse(null, { status: 401 })),
      mswHttp.post('/api/auth/register', () => (calls++, HttpResponse.json(ana, { status: 201 }))),
    );
    renderRoute('/cadastro');
    await fill('Senha-bem-longa', 'Senha-bem-longa');
    await userEvent.click(screen.getByRole('button', { name: 'Criar conta' }));
    expect(await screen.findByText('A senha precisa cumprir todas as regras abaixo.')).toBeInTheDocument();
    expect(calls).toBe(0);
  });
});
