import { useState } from 'react';

type ITimeInputs = {
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly invalid: boolean;
  readonly describedBy?: string;
};
type IDraft = { hour: string; minute: string };

const LIMITS = { hour: 23, minute: 59 } as const;
const PARTS = [
  { id: 'hour', label: 'Hora' },
  { id: 'minute', label: 'Minuto' },
] as const;

const split = (value: string): IDraft => ({ hour: value.slice(0, 2), minute: value.slice(3, 5) });

/** Hora e minuto digitáveis. O rascunho existe para "9" não virar "09" no meio da digitação. */
export default function TimeInputs({ value, onChange, invalid, describedBy }: ITimeInputs) {
  const [draft, setDraft] = useState<IDraft | null>(null);
  const shown = draft ?? split(value);

  const change = (part: keyof IDraft, raw: string) => {
    if (!/^\d{0,2}$/.test(raw) || Number(raw) > LIMITS[part]) return;
    const next = { ...shown, [part]: raw };
    setDraft(next);
    onChange(next.hour && next.minute ? `${next.hour.padStart(2, '0')}:${next.minute.padStart(2, '0')}` : '');
  };

  return (
    <div className="flex items-center gap-1">
      {PARTS.map(({ id, label }, index) => (
        <div key={id} className="contents">
          {index > 0 && <span aria-hidden="true">:</span>}
          <label>
            <span className="sr-only">{label}</span>
            <input
              type="text"
              inputMode="numeric"
              autoComplete="off"
              maxLength={2}
              value={shown[id]}
              aria-invalid={invalid || undefined}
              aria-describedby={describedBy}
              onChange={(event) => change(id, event.target.value)}
              onFocus={(event) => event.target.select()}
              onBlur={() => {
                if (shown.hour && shown.minute) setDraft(null); // completo: volta a mostrar o valor, com o zero à esquerda
              }}
              className="time min-h-12 w-14 rounded-control border border-control bg-surface text-center text-base"
            />
          </label>
        </div>
      ))}
    </div>
  );
}
