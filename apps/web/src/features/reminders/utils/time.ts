import { DateTime } from 'luxon';

/** Formato do <input type="datetime-local">. */
const LOCAL_INPUT = "yyyy-MM-dd'T'HH:mm";
const TOLERANCE_MS = 60_000; // igual à API (PAST_TOLERANCE_MS)

/** Hora digitada no fuso escolhido → instante UTC. Hora que não existe avança para o próximo instante válido. */
export function localInputToIso(local: string, zone: string): string {
  return DateTime.fromFormat(local, LOCAL_INPUT, { zone }).toUTC().toISO()!;
}

export function isoToLocalInput(iso: string, zone: string): string {
  return DateTime.fromISO(iso, { zone }).toFormat(LOCAL_INPUT);
}

export function formatTime(iso: string, zone: string): string {
  return DateTime.fromISO(iso, { zone }).toFormat('HH:mm');
}

/** "Hoje" e "Amanhã" são contados no fuso do lembrete, nunca no do aparelho. */
export function formatDayLabel(iso: string, zone: string, now: Date): string {
  const today = DateTime.fromJSDate(now, { zone }).startOf('day');
  const day = DateTime.fromISO(iso, { zone }).startOf('day');
  const diff = Math.round(day.diff(today, 'days').days);
  if (diff === 0) return 'Hoje';
  if (diff === 1) return 'Amanhã';
  return day.setLocale('pt-BR').toFormat('ccc, dd LLL');
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function formatRelative(iso: string, now: Date): string {
  const diffMs = new Date(iso).getTime() - now.getTime();
  const minutes = Math.round(Math.abs(diffMs) / 60_000);
  if (minutes < 1) return 'agora';
  const text =
    minutes < 60
      ? plural(minutes, 'minuto', 'minutos')
      : minutes < 60 * 24
        ? plural(Math.round(minutes / 60), 'hora', 'horas')
        : plural(Math.round(minutes / (60 * 24)), 'dia', 'dias');
  return diffMs > 0 ? `daqui a ${text}` : `há ${text}`;
}

export function isPastBeyondTolerance(iso: string, now: Date): boolean {
  return new Date(iso).getTime() < now.getTime() - TOLERANCE_MS;
}

/** Valor inicial do formulário: a próxima hora cheia no fuso escolhido. */
export function nextFullHourLocal(zone: string, now: Date): string {
  return DateTime.fromJSDate(now, { zone }).plus({ hours: 1 }).startOf('hour').toFormat(LOCAL_INPUT);
}
