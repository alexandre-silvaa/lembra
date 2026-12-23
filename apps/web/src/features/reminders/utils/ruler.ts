import { DateTime } from 'luxon';

type IItem = { id: string; at: number };
/** Régua de `start` a `end` (ms) com `size` px; `card` é o espaço que cada cartão ocupa nela. */
type IScale = { start: number; end: number; size: number; card: number };

const HOUR = 3_600_000;
const position = (at: number, { start, end, size }: IScale) => ((at - start) / (end - start)) * size;
const byTime = (a: IItem, b: IItem) => a.at - b.at;

/** Régua vertical: `anchor` é o horário real; `offset`, onde o cartão cabe sem cobrir o anterior. */
export function layoutRuler(items: readonly IItem[], scale: IScale): (IItem & { offset: number; anchor: number })[] {
  let free = -Infinity;
  return [...items].sort(byTime).map((item) => {
    const anchor = position(item.at, scale);
    const offset = Math.max(anchor, free);
    free = offset + scale.card;
    return { ...item, anchor, offset };
  });
}

/** Régua horizontal: o cartão fica sempre no horário e sobe de faixa quando cobriria o vizinho. */
export function assignLanes(items: readonly IItem[], scale: IScale): (IItem & { lane: number })[] {
  const freeAt: number[] = [];
  return [...items].sort(byTime).map((item) => {
    const x = position(item.at, scale);
    const found = freeAt.findIndex((free) => free <= x);
    const lane = found === -1 ? freeAt.length : found;
    freeAt[lane] = x + scale.card;
    return { ...item, lane };
  });
}

/** Da hora cheia atual até uma hora depois do último lembrete, com marcas espaçadas para caber. */
export function rulerHours(now: Date, times: readonly number[], timezone: string) {
  const start = Math.floor(now.getTime() / HOUR) * HOUR;
  const end = (Math.floor(Math.max(now.getTime(), ...times) / HOUR) + 1) * HOUR;
  const hours = (end - start) / HOUR;
  const step = hours > 12 ? 3 : hours > 6 ? 2 : 1;
  const marks = Array.from({ length: Math.floor(hours / step) + 1 }, (_, i) => {
    const at = start + i * step * HOUR;
    return { at, label: `${DateTime.fromMillis(at, { zone: timezone }).hour}h` };
  });
  return { start, end, marks };
}
