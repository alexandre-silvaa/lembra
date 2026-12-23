import { ChevronLeftIcon } from '@/shared/components/icons';
import Button from '@/shared/components/button';
import type { IHistoryPresentation } from './types';

export default function HistoryPresentation({ rows, loading, error, hasMore, onLoadMore, onRetry, onBack }: IHistoryPresentation) {
  return (
    <main className="mx-auto min-h-dvh max-w-xl px-6 pb-16 pt-6">
      <header className="mb-6 flex items-center justify-between">
        <h1 className="font-display text-3xl font-bold">Histórico</h1>
        <button type="button" onClick={onBack} className="flex min-h-11 items-center gap-1 font-medium text-primary">
          <ChevronLeftIcon className="size-5" />
          Voltar
        </button>
      </header>

      {error && (
        <div className="py-6">
          <p className="mb-3">Não foi possível carregar o histórico.</p>
          <Button type="button" variant="quiet" onClick={onRetry}>
            Tentar de novo
          </Button>
        </div>
      )}

      {!error && !loading && rows.length === 0 && <p className="py-6 text-text-muted">Nada no histórico ainda.</p>}

      {rows.length > 0 && (
        <ul aria-label="Histórico" className="divide-y divide-border">
          {rows.map((row) => (
            <li key={row.id} className="flex items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p title={row.title} className="truncate">
                  {row.title}
                </p>
                <p className="time text-sm text-text-muted">{row.when}</p>
              </div>
              <span className="shrink-0 text-sm text-text-muted">{row.statusLabel}</span>
            </li>
          ))}
        </ul>
      )}

      {loading && <p aria-busy="true" className="py-6 text-text-muted">Carregando…</p>}
      {hasMore && !loading && (
        <Button type="button" variant="quiet" onClick={onLoadMore} className="mt-4">
          Carregar mais
        </Button>
      )}
    </main>
  );
}
