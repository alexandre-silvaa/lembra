import { useCallback, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSession } from '@/features/auth';
import type { IReminderApi } from '@/shared/@types/api';
import { useLayout } from '@/shared/context/layout/use-layout';
import { useNow, useOnlineStatus } from '@/shared/hooks';
import { useDayView } from '../hooks/use-day-view';
import { useReminderMutations } from '../hooks/use-reminder-mutations';
import { useReminders } from '../hooks/use-reminders';
import { nextOccurrenceAfter } from '../utils/occurrences';
import { splitDay } from '../utils/split-day';
import { formatTime } from '../utils/time';
import HomePresentation from './presentation';
import type { IHomePresentation } from './types';

const CHECK_MS = 250;

const prefersReducedMotion = () =>
  typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Se concluir este aviso ainda deixa outros da mesma repetição pela frente. */
function continues({ dueAt, timezone, recurrence }: IReminderApi, now: Date): boolean {
  if (!recurrence) return false;
  const due = new Date(dueAt);
  return nextOccurrenceAfter(due, timezone, recurrence, due > now ? due : now) !== null;
}

export default function HomeContainer() {
  const navigate = useNavigate();
  const { user } = useSession();
  const timezone = user!.timezone;
  const [view, setView] = useDayView();
  const { notify } = useLayout();
  const now = useNow();
  const online = useOnlineStatus();
  const query = useReminders();
  const { complete, snooze } = useReminderMutations();
  const [snoozingId, setSnoozingId] = useState<string | null>(null);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [completing, setCompleting] = useState<ReadonlySet<string>>(new Set());
  const inFlight = useRef(new Set<string>());

  const reminders = useMemo(() => query.data ?? [], [query.data]);
  const day = useMemo(() => splitDay(reminders, now, timezone), [reminders, now, timezone]);

  const onComplete = useCallback((id: string) => {
    if (!inFlight.current.has(id)) setConfirmingId(id);
  }, []);

  const completeNow = useCallback(
    (id: string) => {
      if (inFlight.current.has(id)) return;
      inFlight.current.add(id);
      const run = () =>
        complete.mutate(id, {
          onSuccess: () => notify({ kind: 'success', message: 'Concluído.' }),
          onSettled: () => {
            inFlight.current.delete(id);
            setCompleting((current) => new Set([...current].filter((x) => x !== id)));
          },
        });
      if (prefersReducedMotion()) return run();
      setCompleting((current) => new Set(current).add(id));
      setTimeout(run, CHECK_MS);
    },
    [complete, notify],
  );

  // Concluído por outro aparelho ou pela notificação, sai da lista e o modal fecha sozinho.
  const confirming = reminders.find((item) => item.id === confirmingId);
  const onConfirmComplete = () => {
    if (confirming) completeNow(confirming.id);
    setConfirmingId(null);
  };

  const snoozing = reminders.find((item) => item.id === snoozingId);
  const onPickSnooze = (minutes: number) => {
    if (!snoozingId) return;
    snooze.mutate(
      { id: snoozingId, minutes },
      { onSuccess: () => notify({ kind: 'success', message: 'Adiado.' }) },
    );
    setSnoozingId(null);
  };

  const props: IHomePresentation = {
    view,
    onChangeView: setView,
    attention: day.attention[view],
    today: day.today,
    periods: day.periods,
    later: day.later,
    now,
    nowLabel: `Agora, ${formatTime(now.toISOString(), timezone)}`,
    timezone,
    loading: query.isLoading,
    error: query.isError && !query.data,
    online,
    completing,
    snoozing: snoozing ? { id: snoozing.id, timezone: snoozing.timezone } : null,
    onSnooze: setSnoozingId,
    onPickSnooze,
    onCloseSnooze: () => setSnoozingId(null),
    onComplete,
    confirming: confirming ? { title: confirming.title, continues: continues(confirming, now) } : null,
    onConfirmComplete,
    onCancelComplete: () => setConfirmingId(null),
    onOpen: (id) => void navigate(`/lembretes/${id}/editar`),
    onCreate: () => void navigate('/novo'),
    onRetry: () => void query.refetch(),
  };
  return <HomePresentation {...props} />;
}
