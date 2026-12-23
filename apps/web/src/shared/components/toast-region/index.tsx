import { useLayout } from '@/shared/context/layout/use-layout';

/** Sucessos são anunciados com educação (status); erros interrompem (alert). */
export default function ToastRegion() {
  const { toasts, dismiss } = useLayout();
  const messages = toasts.filter((toast) => toast.kind !== 'error');
  const errors = toasts.filter((toast) => toast.kind === 'error');

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-24 z-50 flex flex-col items-start gap-2 px-6 wide:bottom-6 wide:items-center">
      <div role="status" aria-live="polite" className="contents">
        {messages.map((toast) => (
          <p key={toast.id} className="pointer-events-auto rounded-control bg-primary px-4 py-3 text-on-primary">
            {toast.message}
          </p>
        ))}
      </div>
      {errors.map((toast) => (
        <p
          key={toast.id}
          role="alert"
          className="pointer-events-auto flex items-center gap-3 rounded-control bg-error px-4 py-3 text-background"
        >
          {toast.message}
          <button type="button" onClick={() => dismiss(toast.id)} className="underline">
            Fechar
          </button>
        </p>
      ))}
    </div>
  );
}
