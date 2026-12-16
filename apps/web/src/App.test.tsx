import { render, screen } from '@testing-library/react';
import { http as mswHttp, HttpResponse } from 'msw';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { server } from '@/test/server';
import { describe, expect, it } from 'vitest';
import App from './App';

describe('App', () => {
  it('monta os providers e renderiza a rota filha pelo Outlet', () => {
    server.use(mswHttp.get('/api/me', () => new HttpResponse(null, { status: 401 })));
    render(
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route element={<App />}>
            <Route path="/" element={<p>conteúdo da rota</p>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText('conteúdo da rota')).toBeInTheDocument();
  });
});
