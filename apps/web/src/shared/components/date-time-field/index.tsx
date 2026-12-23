import { useId, useState } from 'react';
import { CalendarIcon } from '@/shared/components/icons';
import Sheet from '@/shared/components/sheet';
import { useNow } from '@/shared/hooks';
import Calendar from './calendar';
import TimeInputs from './time-inputs';
import type { IDateTimeField, ITimeField } from './types';
import { addDays, shortDay, todayIn } from './utils';

export function TimeField({ label, value, onChange, error }: ITimeField) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={`${id}-rotulo`} className="flex flex-col gap-1.5">
      <span id={`${id}-rotulo`} className="text-sm font-semibold">
        {label}
      </span>
      <TimeInputs value={value} onChange={onChange} invalid={Boolean(error)} describedBy={error ? `${id}-erro` : undefined} />
      {error && (
        <p id={`${id}-erro`} className="text-sm text-error">
          {error}
        </p>
      )}
    </div>
  );
}

/** Dia pelo calendário e hora digitada, sem o controle nativo do navegador. */
export default function DateTimeField({ label, value, onChange, timezone, error, mode = 'datetime', ref }: IDateTimeField) {
  const id = useId();
  const now = useNow();
  const [open, setOpen] = useState(false);
  const [date = '', time = ''] = value.split('T');
  const today = todayIn(timezone, now);
  const errorId = error ? `${id}-erro` : undefined;

  const pick = (next: string) => {
    onChange(mode === 'date' ? next : `${next}T${time}`);
    setOpen(false);
  };
  const shortcuts = [
    { label: 'Hoje', date: today },
    { label: 'Amanhã', date: addDays(today, 1) },
  ];

  return (
    <div role="group" aria-labelledby={`${id}-rotulo`} aria-describedby={errorId} className="flex flex-col gap-1.5">
      <span id={`${id}-rotulo`} className="text-sm font-semibold">
        {label}
      </span>
      <div className="flex flex-wrap items-center gap-2">
        {mode === 'datetime' &&
          shortcuts.map((shortcut) => (
            <button
              key={shortcut.label}
              type="button"
              aria-pressed={date === shortcut.date}
              onClick={() => pick(shortcut.date)}
              className={`min-h-12 rounded-control border px-4 ${date === shortcut.date ? 'border-primary bg-primary font-semibold text-on-primary' : 'border-control bg-surface'}`}
            >
              {shortcut.label}
            </button>
          ))}
        <button
          ref={ref}
          type="button"
          aria-haspopup="dialog"
          aria-describedby={errorId}
          onClick={() => setOpen(true)}
          className="flex min-h-12 items-center gap-2 rounded-control border border-control bg-surface px-3"
        >
          <CalendarIcon className="size-5 text-primary" />
          <span className="sr-only">Dia: </span>
          {date ? shortDay(date, today) : 'escolher'}
        </button>
        {mode === 'datetime' && (
          <TimeInputs value={time} onChange={(next) => onChange(`${date}T${next}`)} invalid={Boolean(error)} describedBy={errorId} />
        )}
      </div>
      {error && (
        <p id={errorId} className="text-sm text-error">
          {error}
        </p>
      )}
      <Sheet open={open} title="Escolha o dia" onClose={() => setOpen(false)}>
        <Calendar value={date} today={today} onPick={pick} />
      </Sheet>
    </div>
  );
}
