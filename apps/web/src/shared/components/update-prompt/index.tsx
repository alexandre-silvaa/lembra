import { useRegisterSW } from 'virtual:pwa-register/react';

/** Nova versão baixada e esperando: o usuário decide quando recarregar (nunca no meio de um formulário). */
export default function UpdatePrompt() {
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW();
  if (!needRefresh) return null;
  return (
    <div role="status" className="fixed inset-x-4 bottom-24 z-40 wide:bottom-6 wide:left-auto wide:right-6 wide:w-96 flex items-center justify-between gap-3 rounded-control border border-border bg-surface px-4 py-3">
      <p>Nova versão disponível.</p>
      <button type="button" onClick={() => void updateServiceWorker(true)} className="min-h-11 font-medium text-primary underline">
        Atualizar
      </button>
    </div>
  );
}
