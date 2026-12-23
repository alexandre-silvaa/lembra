import type { IButton } from './types';

const VARIANTS = {
  primary: 'bg-primary text-on-primary hover:bg-primary-hover',
  quiet: 'bg-transparent text-primary border border-control hover:bg-surface',
  danger: 'bg-error text-background hover:opacity-90',
} as const;

export default function Button({ variant = 'primary', loading = false, disabled, type = 'button', className = '', children, ...rest }: IButton) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`min-h-11 rounded-control px-5 font-semibold disabled:opacity-60 ${VARIANTS[variant]} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}
