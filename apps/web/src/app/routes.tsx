import { createBrowserRouter, Navigate, type RouteObject } from 'react-router-dom';
import App from '@/App';
import { CadastroContainer, LoginContainer } from '@/features/auth';
import { HomeContainer } from '@/features/reminders';
import { PublicOnly, RequireSession } from './route-guards';

// As telas protegidas entram nas tarefas 7, 8 e 10; por enquanto, marcadores.
export const appRoutes: RouteObject[] = [
  {
    element: <App />,
    children: [
      {
        element: <PublicOnly />,
        children: [
          { path: '/entrar', element: <LoginContainer /> },
          { path: '/cadastro', element: <CadastroContainer /> },
        ],
      },
      {
        element: <RequireSession />,
        children: [
          { path: '/', element: <HomeContainer /> },
          { path: '/novo', element: <p>novo</p> },
          { path: '/lembretes/:id/editar', element: <p>editar</p> },
          { path: '/historico', element: <p>histórico</p> },
          { path: '/configuracoes', element: <p>configurações</p> },
        ],
      },
      { path: '*', element: <Navigate to="/" replace /> },
    ],
  },
];

export const router = createBrowserRouter(appRoutes);
