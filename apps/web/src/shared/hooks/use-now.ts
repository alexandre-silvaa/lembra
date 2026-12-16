import { useEffect, useState } from 'react';

/** Hora atual, atualizada a cada minuto (para "daqui a 42 minutos" não ficar parado). */
export function useNow(intervalMs = 60_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
