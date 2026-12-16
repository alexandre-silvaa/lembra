import type { IScreenLoader } from './types';

export default function ScreenLoader({ label = 'Carregando' }: IScreenLoader) {
  return (
    <div role="status" className="grid min-h-dvh place-items-center text-text-muted">
      <p>{label}…</p>
    </div>
  );
}
