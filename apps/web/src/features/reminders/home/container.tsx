import { useCallback, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLayout } from '@/shared/context/layout/use-layout';
import { useNow, useOnlineStatus } from '@/shared/hooks';
import { useReminderMutations } from '../hooks/use-reminder-mutations';
import { useReminders } from '../hooks/use-reminders';
import { groupByDay, pickNext } from '../utils/group';
import { toView } from '../utils/to-view';
import HomePresentation from './presentation';
import type { IHomePresentation } from './types';

const UNTIE_MS = 250;

const prefersReducedMotion = () =>
  typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export default function HomeContainer() {
  const navigate = useNavigate();
  const { notify } = useLayout();
  const now = useNow();
  const online = useOnlineStatus();
  const query = useReminders();
  const { complete } = useReminderMutations();
  const [untying, setUntying] = useState<ReadonlySet<string>>(new Set());
  const untied = useRef(new Set<string>());

  const reminders = useMemo(() => query.data ?? [], [query.data]);
  const groups = useMemo(
    () => groupByDay(reminders, now).map((g) => ({ label: g.label, rows: g.items.map((item) => toView(item, now)) })),
    [reminders, now],
  );
  const nextApi = useMemo(() => pickNext(reminders, now), [reminders, now]);

  const onComplete = useCallback(
    (id: string) => {
      if (untied.current.has(id)) return;
      untied.current.add(id);
      const run = () =>
        complete.mutate(id, {
          onSuccess: () => notify({ kind: 'success', message: 'Concluído.' }),
          onSettled: () => {
            untied.current.delete(id);
            setUntying((current) => new Set([...current].filter((x) => x !== id)));
          },
        });
      if (prefersReducedMotion()) return run();
      setUntying((current) => new Set(current).add(id));
      setTimeout(run, UNTIE_MS);
    },
    [complete, notify],
  );

  const props: IHomePresentation = {
    next: nextApi ? toView(nextApi, now) : null,
    groups,
    loading: query.isLoading,
    error: query.isError && !query.data,
    online,
    untying,
    onComplete,
    onOpen: (id) => void navigate(`/lembretes/${id}/editar`),
    onCreate: () => void navigate('/novo'),
    onRetry: () => void query.refetch(),
  };
  return <HomePresentation {...props} />;
}
