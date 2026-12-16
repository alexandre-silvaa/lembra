import { Link } from 'react-router-dom';
import SnoozeSheet from '../form/components/snooze-sheet';
import EmptyState from './components/empty-state';
import NextReminder from './components/next-reminder';
import Thread from './components/thread';
import type { IHomePresentation } from './types';

export default function HomePresentation(props: IHomePresentation) {
  const { next, groups, loading, error, online, onCreate, onRetry } = props;
  return (
    <main className="mx-auto min-h-dvh max-w-xl px-6 pb-32 pt-6">
      <header className="mb-6 flex items-center justify-between">
        <h1 className="font-display text-3xl font-bold">lembra</h1>
        <nav aria-label="Principal" className="flex items-center gap-4">
          <Link to="/historico" className="min-h-11 content-center text-primary underline">
            Histórico
          </Link>
          <Link to="/configuracoes" aria-label="Configurações" className="grid min-h-11 min-w-11 place-items-center text-primary">
            <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="3" />
              <path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1" />
            </svg>
          </Link>
        </nav>
      </header>

      {!online && (
        <p className="mb-4 rounded-control border border-border bg-surface px-4 py-2 text-text-muted">
          Sem conexão. Mostrando o que está salvo neste aparelho.
        </p>
      )}

      {loading && <p aria-busy="true" className="py-10 text-text-muted">Carregando seus lembretes…</p>}

      {error && !loading && (
        <div className="py-10">
          <p className="mb-3">Não foi possível carregar os lembretes.</p>
          <button type="button" onClick={onRetry} className="min-h-11 rounded-control border border-border px-4 text-primary">
            Tentar de novo
          </button>
        </div>
      )}

      {!loading && !error && groups.length === 0 && <EmptyState />}
      {!loading && !error && groups.length > 0 && (
        <>
          <NextReminder next={next} />
          <Thread groups={groups} untying={props.untying} onComplete={props.onComplete} onOpen={props.onOpen} onSnooze={props.onSnooze} />
        </>
      )}

      <SnoozeSheet
        open={props.snoozing !== null}
        timezone={props.snoozing?.timezone ?? 'UTC'}
        onPick={props.onPickSnooze}
        onClose={props.onCloseSnooze}
      />

      <button
        type="button"
        aria-label="Novo lembrete"
        disabled={!online}
        onClick={onCreate}
        className="fixed bottom-6 right-6 grid size-14 place-items-center rounded-full bg-primary text-3xl text-on-primary disabled:opacity-50"
      >
        +
      </button>
    </main>
  );
}
