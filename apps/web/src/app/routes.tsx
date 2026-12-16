import { createBrowserRouter, Navigate, type RouteObject } from 'react-router-dom';
import App from '@/App';
import { CadastroContainer, LoginContainer } from '@/features/auth';
import { SettingsContainer } from '@/features/settings';
import { FormContainer, HistoryContainer, HomeContainer } from '@/features/reminders';
import { PublicOnly, RequireSession } from './route-guards';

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
          { path: '/configuracoes', element: <SettingsContainer /> },
        ],
      },
      { path: '*', element: <Navigate to="/" replace /> },
    ],
  },
];

export const router = createBrowserRouter(appRoutes);
