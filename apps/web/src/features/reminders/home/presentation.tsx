import { Link } from 'react-router-dom';
import Button from '@/shared/components/button';
import { GearIcon } from '@/shared/components/icons';
import SnoozeSheet from '../form/components/snooze-sheet';
import CompleteConfirm from './components/complete-confirm';
import DayPeriods from './components/day-periods';
import DayRuler from './components/day-ruler';
import EmptyState from './components/empty-state';
import ReminderList from './components/reminder-list';
import ViewSwitch from './components/view-switch';
import type { IHomePresentation } from './types';

const FRAME = 'mx-auto w-full max-w-6xl px-6 wide:px-8';

export default function HomePresentation(props: IHomePresentation) {
  const { view, attention, today, periods, later, nowLabel, loading, error, online } = props;
  const { completing, onComplete, onOpen, onSnooze } = props;
  const actions = { completing, onComplete, onOpen, onSnooze };
  const ready = !loading && !error;
  const empty = ready && attention.length + later.length + periods.flatMap((period) => period.rows).length === 0;
  return (
    <main className="min-h-dvh pb-28 wide:pb-16">
      <header className={`${FRAME} flex items-center justify-between py-4 wide:py-6`}>
        <h1 className="font-display text-3xl font-bold">lembra</h1>
        <nav aria-label="Principal" className="flex items-center gap-2">
          <Link to="/historico" className="grid min-h-11 place-items-center px-2 font-medium text-primary">
            Histórico
          </Link>
          <Link to="/configuracoes" aria-label="Configurações" className="grid size-11 place-items-center text-primary">
            <GearIcon />
          </Link>
          {/* Um botão só: fixo ao alcance do polegar no celular, no cabeçalho no computador. */}
          <Button
            disabled={!online}
            onClick={props.onCreate}
            className="fixed bottom-6 right-6 z-10 ring-6 ring-background wide:static wide:ring-0"
          >
            Novo lembrete
          </Button>
        </nav>
      </header>

      {!online && (
        <div className={`${FRAME} mb-4`}>
          <p className="rounded-control border border-border bg-surface px-4 py-2 text-text-muted">
            Sem conexão. Mostrando o que está salvo neste aparelho.
          </p>
        </div>
      )}

      {loading && (
        <p aria-busy="true" className={`${FRAME} py-10 text-text-muted`}>
          Carregando seus lembretes…
        </p>
      )}

      {error && !loading && (
        <div className={`${FRAME} py-10`}>
          <p className="mb-3">Não foi possível carregar os lembretes.</p>
          <Button variant="quiet" onClick={props.onRetry}>
            Tentar de novo
          </Button>
        </div>
      )}

      {empty && (
        <div className={FRAME}>
          <EmptyState />
        </div>
      )}

      {ready && !empty && (
        <>
          <div className={`${FRAME} pb-4`}>
            <ViewSwitch view={view} onChange={props.onChangeView} />
          </div>
          {attention.length > 0 && (
            <div className={`${FRAME} pb-5`}>
              <ReminderList label="Atrasados e avisados" rows={attention} className="rounded-control border-2 border-accent bg-surface py-1" {...actions} />
            </div>
          )}
          {view === 'periods' ? (
            <DayPeriods periods={periods} nowLabel={nowLabel} {...actions} />
          ) : (
            <section aria-labelledby="hoje" className={FRAME}>
              <h2 id="hoje" className="mb-3 font-display text-xl font-semibold">
                Hoje
              </h2>
              <DayRuler rows={today} now={props.now} nowLabel={nowLabel} timezone={props.timezone} {...actions} />
            </section>
          )}
          <div className={`${FRAME} flex flex-col gap-6 pt-8`}>
            {later.map((group) => (
              <section key={group.label}>
                <h2 className="font-display text-xl font-semibold">{group.label}</h2>
                <ReminderList label={group.label} rows={group.rows} className="-ml-2 mt-1 wide:grid wide:grid-cols-2 wide:gap-x-10" {...actions} />
              </section>
            ))}
          </div>
        </>
      )}

      <CompleteConfirm reminder={props.confirming} onConfirm={props.onConfirmComplete} onCancel={props.onCancelComplete} />
      <SnoozeSheet
        open={props.snoozing !== null}
        timezone={props.snoozing?.timezone ?? 'UTC'}
        onPick={props.onPickSnooze}
        onClose={props.onCloseSnooze}
      />
    </main>
  );
}
