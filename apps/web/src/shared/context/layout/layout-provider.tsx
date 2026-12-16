import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { LayoutContext, type INotification, type IToast } from './layout-context';

const TOAST_MS = 5000;

type ILayoutProvider = { readonly children: ReactNode };

export default function LayoutProvider({ children }: ILayoutProvider) {
  const [loading, setLoading] = useState(false);
  const [toasts, setToasts] = useState<readonly IToast[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const notify = useCallback(
    (notification: INotification) => {
      const id = nextId.current++;
      setToasts((current) => [...current, { ...notification, id }]);
      setTimeout(() => dismiss(id), TOAST_MS);
    },
    [dismiss],
  );

  const value = useMemo(() => ({ loading, toasts, setLoading, notify, dismiss }), [loading, toasts, notify, dismiss]);
  return <LayoutContext value={value}>{children}</LayoutContext>;
}
