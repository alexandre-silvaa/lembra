import { RepeatIcon } from '@/shared/components/icons';
import type { IHomePresentation, IReminderView } from '../types';

export type IRowActions = Pick<IHomePresentation, 'completing' | 'onComplete' | 'onOpen' | 'onSnooze'>;

type IReminderRow = {
  readonly row: IReminderView;
  /** Na régua a posição já mostra a hora: ela vai na linha de baixo e sobra espaço para o título. */
  readonly timeInline?: boolean;
} & IRowActions;

/** Conteúdo de um lembrete; quem usa põe o <li>. A cor do texto vem do fundo (as faixas do dia a mudam). */
export default function ReminderRow({ row, timeInline = false, completing, onComplete, onOpen, onSnooze }: IReminderRow) {
  const details = [timeInline ? row.time : null, row.relative].filter(Boolean).join(', ');
  return (
    <div className="flex min-w-0 items-center gap-1">
      <button type="button" aria-label={`Concluir ${row.title}`} onClick={() => onComplete(row.id)} className="grid size-11 shrink-0 place-items-center">
        <svg aria-hidden="true" viewBox="0 0 24 24" className="size-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="10" />
          {completing.has(row.id) && <path d="M7 12.5l3.5 3.5L17 9" />}
        </svg>
      </button>
      {!timeInline && <span className="time w-14 shrink-0 text-xl font-semibold">{row.time}</span>}
      <div className="min-w-0 flex-1">
        <button type="button" title={row.title} onClick={() => onOpen(row.id)} className="block min-h-7 w-full truncate text-left font-medium">
          {row.title}
        </button>
        {(details || row.badge || row.repeats) && (
          <p className={`flex items-center gap-x-2 text-sm ${timeInline ? '' : 'flex-wrap'}`}>
            {details && <span className="shrink-0">{details}</span>}
            {row.badge && (
              <span className={`${timeInline ? 'shrink-0' : 'min-w-0'} ${row.state === 'overdue' ? 'rounded bg-accent px-1.5 font-medium text-on-accent' : 'font-medium'}`}>{row.badge}</span>
            )}
            {row.repeats && (
              <span className="flex min-w-0 items-center gap-1">
                <RepeatIcon className="size-3.5 shrink-0" />
                <span className="truncate">{row.repeats}</span>
              </span>
            )}
          </p>
        )}
      </div>
      {/* Adiar um lembrete que ainda não venceu anteciparia o aviso: só vale para atrasado, avisado ou já adiado. */}
      {row.state !== 'pending' && (
        <button type="button" aria-label={`Adiar ${row.title}`} onClick={() => onSnooze(row.id)} className="min-h-11 shrink-0 px-3 text-sm font-medium underline">
          Adiar
        </button>
      )}
    </div>
  );
}
