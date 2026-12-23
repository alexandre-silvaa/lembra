import type { IPeriodView } from '../types';
import type { IRowActions } from './reminder-row';
import ReminderList from './reminder-list';

type IDayPeriods = { readonly periods: readonly IPeriodView[]; readonly nowLabel: string } & IRowActions;

const TONE = {
  dawn: 'bg-night text-on-night',
  morning: 'bg-morning text-text',
  afternoon: 'bg-afternoon text-text',
  night: 'bg-night text-on-night',
} as const;

/** O dia em faixas que escurecem com as horas: empilhadas no celular, lado a lado no computador. */
export default function DayPeriods({ periods, nowLabel, ...actions }: IDayPeriods) {
  return (
    <div className="wide:grid wide:min-h-96 wide:auto-cols-fr wide:grid-flow-col">
      {periods.map((period) => (
        <section
          key={period.id}
          aria-labelledby={`periodo-${period.id}`}
          className={`px-6 py-5 wide:px-4 xl:px-6 ${TONE[period.id]} ${period.past && period.rows.length === 0 ? 'max-wide:hidden' : ''}`}
        >
          <div className="flex items-baseline justify-between gap-3">
            <h2 id={`periodo-${period.id}`} className="font-display text-2xl font-semibold">
              {period.label}
            </h2>
            {period.current && <p className="text-sm font-medium">{nowLabel}</p>}
          </div>
          {period.rows.length > 0 && <ReminderList label={period.label} rows={period.rows} className="-ml-2 mt-1" {...actions} />}
        </section>
      ))}
    </div>
  );
}
