import { http as mswHttp, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { server } from '@/test/server';
import { authApi } from './api';

const ana = { id: 'u1', email: 'ana@exemplo.com', timezone: 'America/Sao_Paulo' };

describe('authApi', () => {
  it('login busca o usuário depois (a API só devolve o id)', async () => {
    server.use(
      mswHttp.post('/api/auth/login', () => HttpResponse.json({ id: 'u1' })),
      mswHttp.get('/api/me', () => HttpResponse.json(ana)),
    );
    await expect(authApi.login({ email: 'ana@exemplo.com', password: 'Senha-bem-longa-1' })).resolves.toEqual(ana);
  });

  it('register devolve o usuário criado', async () => {
    server.use(mswHttp.post('/api/auth/register', () => HttpResponse.json(ana, { status: 201 })));
    await expect(
      authApi.register({ email: 'ana@exemplo.com', password: 'Senha-bem-longa-1', timezone: 'America/Sao_Paulo' }),
    ).resolves.toEqual(ana);
  });

  it('logout envia o endpoint quando informado e não envia corpo quando não', async () => {
    const bodies: unknown[] = [];
    server.use(
      mswHttp.post('/api/auth/logout', async ({ request }) => {
        bodies.push(await request.text());
        return new HttpResponse(null, { status: 204 });
      }),
    );
    await authApi.logout({ endpoint: 'https://fcm.googleapis.com/x' });
    await authApi.logout();
    expect(JSON.parse(bodies[0] as string)).toEqual({ endpoint: 'https://fcm.googleapis.com/x' });
    expect(bodies[1]).toBe('');
  });
});
