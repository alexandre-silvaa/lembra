import Button from '@/shared/components/button';
import type { ISettingsPresentation } from '../types';

type INotificationsSection = ISettingsPresentation['notifications'];

export default function NotificationsSection({ status, busy, onEnable, onDisable }: INotificationsSection) {
  return (
    <section aria-labelledby="sec-notificacoes" className="flex flex-col gap-3">
      <h2 id="sec-notificacoes" className="font-display text-xl font-semibold">
        Notificações
      </h2>
      {status === 'unsupported' && <p className="text-text-muted">Este navegador não recebe notificações.</p>}
      {status === 'needs-install' && (
        <p className="text-text-muted">No iPhone, instale o lembra para receber notificações. Os passos estão abaixo.</p>
      )}
      {status === 'denied' && (
        <p>As notificações estão bloqueadas. Reative nas configurações do navegador para este site.</p>
      )}
      {status === 'ready' && (
        <Button type="button" loading={busy} onClick={onEnable}>
          Ativar notificações
        </Button>
      )}
      {status === 'subscribed' && (
        <>
          <p className="text-text-muted">Este aparelho recebe os avisos dos seus lembretes.</p>
          <Button type="button" variant="quiet" loading={busy} onClick={onDisable}>
            Desativar
          </Button>
        </>
      )}
    </section>
  );
}
