import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronLeftIcon, ChevronRightIcon } from '@/shared/components/icons';
import { buildMonth, fullDay, monthName, moveDay } from './utils';

type ICalendar = {
  readonly value: string;
  readonly today: string;
  readonly onPick: (date: string) => void;
};

const WEEKDAYS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'] as const;

/** Calendário de um mês no padrão grid do WAI-ARIA: um só dia no caminho do Tab, setas para os outros. */
export default function Calendar({ value, today, onPick }: ICalendar) {
  const [active, setActive] = useState(value || today);
  const grid = useRef<HTMLDivElement>(null);
  const byKeyboard = useRef(false);

  // Só as teclas levam o foco junto; os botões de mês ficam com ele.
  useEffect(() => {
    if (!byKeyboard.current) return;
    byKeyboard.current = false;
    grid.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus();
  }, [active]);

  const onKeyDown = (event: KeyboardEvent) => {
    const next = moveDay(active, event.key);
    if (!next) return;
    event.preventDefault();
    byKeyboard.current = true;
    setActive(next);
  };

  const [year, month] = active.split('-').map(Number) as [number, number];
  const title = monthName(active);
  const arrow = 'grid size-11 place-items-center rounded-control text-primary disabled:opacity-40';

  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <button type="button" aria-label="Mês anterior" disabled={active.slice(0, 7) <= today.slice(0, 7)} onClick={() => setActive(moveDay(active, 'PageUp')!)} className={arrow}>
          <ChevronLeftIcon />
        </button>
        <p aria-live="polite" className="font-semibold">
          {title}
        </p>
        <button type="button" aria-label="Próximo mês" onClick={() => setActive(moveDay(active, 'PageDown')!)} className={arrow}>
          <ChevronRightIcon />
        </button>
      </div>
      <div ref={grid} role="grid" tabIndex={-1} aria-label={title} onKeyDown={onKeyDown}>
        <div role="row" className="grid grid-cols-7 text-center text-sm text-text-muted">
          {WEEKDAYS.map((name) => (
            <span key={name} role="columnheader" aria-label={name} className="py-1">
              {name.slice(0, 3)}
            </span>
          ))}
        </div>
        {buildMonth(year, month).map((week, index) => (
          <div key={index} role="row" className="grid grid-cols-7">
            {week.map((date, weekday) => {
              if (!date) return <span key={weekday} role="gridcell" />;
              const past = date < today;
              const selected = date === value;
              return (
                <button
                  key={date}
                  type="button"
                  role="gridcell"
                  aria-label={fullDay(date)}
                  aria-selected={selected}
                  aria-disabled={past || undefined}
                  aria-current={date === today ? 'date' : undefined}
                  tabIndex={date === active ? 0 : -1}
                  data-autofocus={date === active ? '' : undefined}
                  onClick={() => {
                    if (!past) onPick(date);
                  }}
                  className={`time h-11 rounded-control ${selected ? 'bg-primary font-semibold text-on-primary' : ''} ${past ? 'cursor-not-allowed text-text-muted line-through opacity-60' : selected ? '' : 'hover:bg-background'} ${date === today && !selected ? 'border-2 border-accent font-semibold' : ''}`}
                >
                  {Number(date.slice(8))}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
