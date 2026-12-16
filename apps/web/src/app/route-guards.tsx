import { Navigate, Outlet } from 'react-router-dom';
import { useSession } from '@/features/auth';
import ScreenLoader from '@/shared/components/screen-loader';

/** Grupo protegido: sem sessão volta para a tela de entrar. A proteção real é a da API. */
export function RequireSession() {
  const { status } = useSession();
  if (status === 'loading') return <ScreenLoader />;
  if (status === 'anonymous') return <Navigate to="/entrar" replace />;
  return <Outlet />;
}

/** Grupo público: quem já tem sessão vai para o início. */
export function PublicOnly() {
  const { status } = useSession();
  if (status === 'loading') return <ScreenLoader />;
  if (status === 'authenticated') return <Navigate to="/" replace />;
  return <Outlet />;
}
