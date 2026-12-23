import type { CSSProperties } from 'react';
import { assignLanes, layoutRuler, rulerHours } from '../../utils/ruler';
import type { IReminderView } from '../types';
import ReminderRow, { type IRowActions } from './reminder-row';

type IDayRuler = {
  readonly rows: readonly IReminderView[];
  readonly now: Date;
  readonly nowLabel: string;
  readonly timezone: string;
} & IRowActions;

const HOUR = 3_600_000;
const PX_PER_HOUR = 48;
const CARD_HEIGHT = 64;
const CARD_GAP = 4;
// Largura da régua no menor computador (900 px): se cabe nela sem cobrir o vizinho, cabe nas maiores.
const WIDE = { size: 580, card: 256 };

const vars = (values: Record<string, string | number>) => values as CSSProperties;

/** A distância entre os lembretes é o tempo entre eles: vertical no celular, horizontal no computador (ver .ruler no CSS). */
export default function DayRuler({ rows, now, nowLabel, timezone, ...actions }: IDayRuler) {
  if (rows.length === 0) return <p className="py-4 text-text-muted">Nada mais para hoje.</p>;

  const times = rows.map((row) => row.at);
  const { start, end, marks } = rulerHours(now, times, timezone);
  const px = (at: number) => `${((at - start) / HOUR) * PX_PER_HOUR}px`;
  const percent = (at: number) => `${((at - start) / (end - start)) * 100}%`;
  const size = ((end - start) / HOUR) * PX_PER_HOUR;
  const vertical = layoutRuler(rows, { start, end, size, card: CARD_HEIGHT + CARD_GAP });
  const lanes = assignLanes(rows, { start, end, ...WIDE });
  const byId = new Map(rows.map((row) => [row.id, row]));
  const height = Math.max(size, vertical.at(-1)!.offset + CARD_HEIGHT / 2);

  return (
    <div className="ruler" style={vars({ '--h': `${height}px`, '--lanes': Math.max(...lanes.map((item) => item.lane)) + 1 })}>
      <div aria-hidden="true" className="ruler-axis" />
      {marks.map((mark) => (
        <span key={mark.at} aria-hidden="true" className="ruler-mark time text-sm text-text-muted" style={vars({ '--y': px(mark.at), '--x': percent(mark.at) })}>
          {mark.label}
        </span>
      ))}
      <p className="ruler-now text-sm font-semibold" style={vars({ '--y': px(now.getTime()), '--x': percent(now.getTime()) })}>
        <span>{nowLabel}</span>
      </p>
      <ul aria-label="Hoje">
        {vertical.map((item, index) => (
          <li
            key={item.id}
            className={`ruler-item ${actions.completing.has(item.id) ? 'concluindo' : ''}`}
            style={vars({
              '--y': `${item.offset}px`,
              '--gap': `${item.offset - item.anchor}px`,
              '--x': percent(item.at),
              '--lane': lanes[index]!.lane,
            })}
          >
            <svg aria-hidden="true" viewBox="0 0 1 1" preserveAspectRatio="none" className="ruler-link">
              <line x1="0" y1="0" x2="1" y2="1" vectorEffect="non-scaling-stroke" />
            </svg>
            <ReminderRow row={byId.get(item.id)!} timeInline {...actions} />
          </li>
        ))}
      </ul>
    </div>
  );
}
