import { DateTime } from 'luxon';
import Sheet from '@/shared/components/sheet';

type ISnoozeSheet = {
  readonly open: boolean;
  /** Fuso do lembrete: "9:00" é o relógio de lá. */
  readonly timezone: string;
  readonly onPick: (minutes: number) => void;
  readonly onClose: () => void;
};

const MAX_MINUTES = 1440;

/** Minutos até o próximo 09:00 no fuso do lembrete, no máximo 1440 (limite da API). */
function nextNineAm(timezone: string, now: Date): { minutes: number; today: boolean } {
  const local = DateTime.fromJSDate(now, { zone: timezone });
  const todayNine = local.set({ hour: 9, minute: 0, second: 0, millisecond: 0 });
  const today = todayNine > local;
  const target = today ? todayNine : todayNine.plus({ days: 1 });
  return { minutes: Math.min(MAX_MINUTES, Math.ceil(target.diff(local, 'minutes').minutes)), today };
}

export default function SnoozeSheet({ open, timezone, onPick, onClose }: ISnoozeSheet) {
  const nine = nextNineAm(timezone, new Date());
  const options = [
    { label: '10 min', minutes: 10 },
    { label: '30 min', minutes: 30 },
    { label: '1 h', minutes: 60 },
    { label: nine.today ? 'Hoje às 9:00' : 'Amanhã às 9:00', minutes: nine.minutes },
  ];
  return (
    <Sheet open={open} title="Adiar lembrete" onClose={onClose}>
      <ul className="flex flex-col gap-2">
        {options.map((option) => (
          <li key={option.label}>
            <button
              type="button"
              onClick={() => onPick(option.minutes)}
              className="min-h-11 w-full rounded-control border border-border px-4 text-left text-primary"
            >
              {option.label}
            </button>
          </li>
        ))}
      </ul>
      <button type="button" onClick={onClose} className="mt-3 min-h-11 w-full rounded-control px-4 text-text-muted">
        Cancelar
      </button>
    </Sheet>
  );
}
