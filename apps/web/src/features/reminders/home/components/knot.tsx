type IKnot = { readonly tied: boolean; readonly alert?: boolean };

/** O nó no fio: amarrado (pendente) ou desfeito (concluído). Decorativo: o estado vai em texto. */
export default function Knot({ tied, alert = false }: IKnot) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={`knot absolute -left-3 top-1 size-6 rounded-full bg-background ${alert ? 'stroke-accent' : 'stroke-primary'}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
    >
      <path d="M3 9c6 0 12 3 18 3M3 15c6 0 12-3 18-3" />
      <circle cx="12" cy="12" r="3.5" className={tied ? (alert ? 'fill-accent' : 'fill-primary') : 'fill-none'} />
    </svg>
  );
}
