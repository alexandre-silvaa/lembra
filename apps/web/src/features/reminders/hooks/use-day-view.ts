import { useCallback, useState } from 'react';

export type IDayView = 'ruler' | 'periods';

// No aparelho, e não na conta: celular e computador podem preferir visões diferentes.
const KEY = 'lembra:day-view';

function read(): IDayView {
  try {
    return localStorage.getItem(KEY) === 'periods' ? 'periods' : 'ruler';
  } catch {
    return 'ruler'; // armazenamento bloqueado pelo navegador
  }
}

export function useDayView(): readonly [IDayView, (view: IDayView) => void] {
  const [view, setView] = useState(read);
  const choose = useCallback((next: IDayView) => {
    setView(next);
    try {
      localStorage.setItem(KEY, next);
    } catch {
      // vale só até fechar o app
    }
  }, []);
  return [view, choose];
}
