import { useEffect, useId, useRef } from 'react';
import { CloseIcon } from '@/shared/components/icons';
import type { ISheet } from './types';

/** O que recebe o Tab: sem os dias do calendário, que têm tabindex -1. */
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Modal: folha na base da tela no celular, diálogo centralizado a partir de 640 px. Foco preso, Esc fecha e o foco volta para quem abriu. */
export default function Sheet({ open, title, onClose, children }: ISheet) {
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    const focusables = () => Array.from(panel.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []).filter((el) => el.tabIndex >= 0);
    // O conteúdo recebe o foco, não o Fechar; data-autofocus escolhe outro ponto que não o primeiro.
    const start = content.current?.querySelector<HTMLElement>('[data-autofocus]') ?? focusables().find((el) => content.current?.contains(el));
    (start ?? panel.current)?.focus();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden'; // a página atrás não rola junto

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const items = focusables(); // nunca vazio: tem ao menos o Fechar
      const first = items[0]!;
      const last = items[items.length - 1]!;
      const active = document.activeElement;
      if (event.shiftKey && (active === first || active === panel.current || !panel.current?.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !panel.current?.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = overflow;
      opener?.focus();
    };
  }, [open]);

  if (!open) return null;
  return (
    // O fundo escurecido fecha ao toque; o teclado já fecha com Esc (efeito acima), por isso não há onKeyDown aqui.
    <div
      role="presentation"
      className="fixed inset-0 z-40 flex items-end justify-center bg-night/60 sm:items-center sm:p-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="flex max-h-[85dvh] w-full flex-col rounded-t-2xl bg-surface outline-none sm:max-w-md sm:rounded-control"
      >
        <div className="flex items-center justify-between gap-3 py-3 pl-6 pr-3">
          <h2 id={titleId} className="font-display text-xl font-semibold">
            {title}
          </h2>
          <button type="button" aria-label="Fechar" onClick={onClose} className="grid size-11 shrink-0 place-items-center text-text-muted">
            <CloseIcon />
          </button>
        </div>
        <div ref={content} className="overflow-y-auto px-6 pb-6 pt-1.5">
          {children}
        </div>
      </div>
    </div>
  );
}
