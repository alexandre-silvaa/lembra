import Knot from './knot';
import type { IReminderView } from '../types';
import type { IHomePresentation } from '../types';

type IReminderRow = {
  readonly row: IReminderView;
} & Pick<IHomePresentation, 'untying' | 'onComplete' | 'onOpen' | 'onSnooze'>;

export default function ReminderRow({ row, untying, onComplete, onOpen, onSnooze }: IReminderRow) {
  const untyingNow = untying.has(row.id);
  return (
    <li className={`relative flex items-center gap-3 py-3 pl-6 ${untyingNow ? 'desatando' : ''}`}>
      <Knot tied={!untyingNow} alert={row.state === 'overdue'} />
      <span className="time w-14 shrink-0 text-xl font-semibold">{row.time}</span>
      <button
        type="button"
        title={row.title}
        onClick={() => onOpen(row.id)}
        className="min-h-11 min-w-0 flex-1 truncate text-left"
      >
        {row.title}
      </button>
      {row.repeats && (
        <svg role="img" aria-label="Repete" viewBox="0 0 24 24" className="size-5 shrink-0 text-text-muted" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M17 2l3 3-3 3M20 5H8a4 4 0 0 0-4 4v1M7 22l-3-3 3-3M4 19h12a4 4 0 0 0 4-4v-1" />
        </svg>
      )}
      {row.badge && (
        <span className={`shrink-0 rounded-control px-2 py-0.5 text-sm ${row.state === 'overdue' ? 'bg-accent text-on-accent' : 'text-text-muted'}`}>
          {row.badge}
        </span>
      )}
      {/* Adiar um lembrete que ainda não venceu anteciparia o aviso: só vale para atrasado, avisado ou já adiado. */}
      {row.state !== 'pending' && (
        <button
          type="button"
          aria-label={`Adiar ${row.title}`}
          onClick={() => onSnooze(row.id)}
          className="min-h-11 shrink-0 rounded-control px-3 text-sm font-medium text-text-muted"
        >
          Adiar
        </button>
      )}
      <button
        type="button"
        aria-label={`Concluir ${row.title}`}
        onClick={() => onComplete(row.id)}
        className="min-h-11 shrink-0 rounded-control border border-border px-3 text-sm font-medium text-primary"
      >
        Concluir
      </button>
    </li>
  );
}
