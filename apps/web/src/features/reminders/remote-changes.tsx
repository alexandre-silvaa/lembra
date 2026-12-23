import { useRemoteChanges } from './hooks/use-remote-changes';

/** Sem tela: só mantém os lembretes da aba em dia com as notificações. */
export default function RemoteChanges() {
  useRemoteChanges();
  return null;
}
