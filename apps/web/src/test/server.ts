import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';

// Cada teste registra os handlers de que precisa com server.use(...).
// Único padrão: a tela inicial sempre busca a lista ao abrir; testes de fluxo de login/rotas não se importam com ela.
export const server = setupServer(http.get('/api/reminders', () => HttpResponse.json({ items: [], nextCursor: null })));
