import { usePushSession } from './hooks/use-push-session';

/** Sem tela: só mantém o push alinhado com a sessão. */
export default function PushSession() {
  usePushSession();
  return null;
}
