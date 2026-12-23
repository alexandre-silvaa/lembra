import { yupResolver } from '@hookform/resolvers/yup';
import { useMemo, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useNavigate, useParams } from 'react-router-dom';
import { useSession } from '@/features/auth';
import { useLayout } from '@/shared/context/layout/use-layout';
import { useNow, useRequestHandler, useSingleFlight } from '@/shared/hooks';
import { charCount } from '@/shared/utils/char-count';
import { executeOnServerError } from '@/shared/utils/execute-on-server-error';
import { useReminder } from '../hooks/use-reminder';
import { useReminderMutations } from '../hooks/use-reminder-mutations';
import { newValues, previewOf, toBody, toPatch, valuesOf } from './mapping';
import FormPresentation from './presentation';
import { END_MESSAGE, END_TOO_FAR_MESSAGE, PAST_MESSAGE, WINDOW_MESSAGE, reminderFormSchema, type ReminderFormSchema } from './schema';
import type { IFormPresentation } from './types';

const ALL_ZONES = Intl.supportedValuesOf('timeZone');
const SAVE_FAILED = 'Não foi possível salvar. Verifique a conexão e tente de novo.';

/** Em que campo mostrar cada recusa da API; null quando ela não é de um campo. */
function fieldOf(message: string, values: ReminderFormSchema): 'when' | 'endDays' | 'endDate' | null {
  if (message === PAST_MESSAGE || message === WINDOW_MESSAGE) return 'when';
  if (message === END_MESSAGE || message === END_TOO_FAR_MESSAGE) return values.endMode === 'days' ? 'endDays' : 'endDate';
  return null;
}

export default function FormContainer() {
  const { id } = useParams();
  const editing = Boolean(id);
  const navigate = useNavigate();
  const { user } = useSession();
  const homeZone = user!.timezone;
  const { notify } = useLayout();
  const { performRequestWithHandlers } = useRequestHandler();
  const singleFlight = useSingleFlight();
  const { create, update, remove } = useReminderMutations();
  const existing = useReminder(id);
  const [submitting, setSubmitting] = useState(false);
  const [zoneOpen, setZoneOpen] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const original = existing.data;
  const initial = useMemo(
    () => (original ? valuesOf(original) : newValues(homeZone, new Date())),
    [original, homeZone],
  );

  const {
    register,
    handleSubmit,
    setError,
    control,
    formState: { errors },
  } = useForm<ReminderFormSchema>({
    resolver: yupResolver(reminderFormSchema),
    defaultValues: initial,
    values: original ? initial : undefined,
    context: { unchangedWhen: original ? initial.when : undefined },
  });

  const values: ReminderFormSchema = { ...initial, ...useWatch({ control }) };
  const { timezone, recurrence } = values;
  const now = useNow();
  const preview = previewOf(values, now, original);

  const zones = (ALL_ZONES.includes(timezone) ? ALL_ZONES : [timezone, ...ALL_ZONES]).map((zone) => ({ value: zone, label: zone }));

  const submit = handleSubmit((submitted) =>
    performRequestWithHandlers({
      setCustomLoader: setSubmitting,
      showErrorMessage: false,
      onRequest: async () => {
        if (editing) {
          const patch = toPatch(submitted, original!);
          if (Object.keys(patch).length > 0) await update.mutateAsync({ id: id!, body: patch });
        } else {
          await create.mutateAsync(toBody(submitted, new Date()));
        }
        notify({ kind: 'success', message: editing ? 'Lembrete salvo.' : 'Lembrete criado.' });
        void navigate('/');
      },
      onError: async (error) => {
        executeOnServerError(error, (res) => {
          const field = res.statusCode === 422 ? fieldOf(res.message, submitted) : null;
          if (field) setError(field, { message: res.message });
          else notify({ kind: 'error', message: res.statusCode === 0 ? SAVE_FAILED : res.message });
        });
      },
    }),
  );

  const props: IFormPresentation = {
    values: {
      timezone,
      recurrence,
      startsNow: recurrence === 'interval' && values.startMode === 'now',
      windowMode: values.windowMode,
      endMode: values.endMode,
      recurring: Boolean(original?.recurrence) || recurrence !== 'none',
    },
    errors: {
      title: errors.title?.message,
      note: errors.note?.message,
      when: errors.when?.message,
      timezone: errors.timezone?.message,
      every: errors.every?.message,
      endDays: errors.endDays?.message,
      endDate: errors.endDate?.message,
      windowStart: errors.windowStart?.message,
      windowEnd: errors.windowEnd?.message,
    },
    preview,
    submitting,
    editing,
    loading: editing && existing.isLoading,
    loadError: editing && existing.isError,
    onSubmit: () => void singleFlight(() => submit()),
    onCancel: () => void navigate(-1),
    onDelete: editing ? () => setConfirmingDelete(true) : undefined,
    register,
    control,
    titleCount: charCount(values.title ?? ''),
    noteCount: charCount(values.note ?? ''),
    zones,
    zoneOpen,
    onToggleZone: () => setZoneOpen((open) => !open),
    confirmingDelete,
    onConfirmDelete: () => {
      setConfirmingDelete(false);
      remove.mutate(id!, {
        onSuccess: () => {
          notify({ kind: 'success', message: 'Excluído.' });
          void navigate('/');
        },
      });
    },
    onCloseDelete: () => setConfirmingDelete(false),
  };
  return <FormPresentation {...props} />;
}
