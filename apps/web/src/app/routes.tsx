import { createBrowserRouter, Navigate, type RouteObject } from 'react-router-dom';
import App from '@/App';
import { CadastroContainer, LoginContainer } from '@/features/auth';
import { FormContainer, HistoryContainer, HomeContainer } from '@/features/reminders';
import { PublicOnly, RequireSession } from './route-guards';

// Configurações entra na tarefa 10; por enquanto, marcador.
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
          { path: '/novo', element: <FormContainer /> },
          { path: '/lembretes/:id/editar', element: <FormContainer /> },
          { path: '/historico', element: <HistoryContainer /> },
          { path: '/configuracoes', element: <p>configurações</p> },
        ],
      },
      { path: '*', element: <Navigate to="/" replace /> },
    ],
  },
];

export const router = createBrowserRouter(appRoutes);
