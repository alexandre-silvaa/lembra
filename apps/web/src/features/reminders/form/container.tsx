import { yupResolver } from '@hookform/resolvers/yup';
import { useMemo, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useNavigate, useParams } from 'react-router-dom';
import { useSession } from '@/features/auth';
import { useLayout } from '@/shared/context/layout/use-layout';
import { useRequestHandler, useSingleFlight } from '@/shared/hooks';
import { charCount } from '@/shared/utils/char-count';
import { executeOnServerError } from '@/shared/utils/execute-on-server-error';
import { useReminder } from '../hooks/use-reminder';
import { useReminderMutations } from '../hooks/use-reminder-mutations';
import type { ICreateReminder } from '../types';
import { isoToLocalInput, localInputToIso, nextFullHourLocal } from '../utils/time';
import { toRecurrenceBody } from '../utils/recurrence';
import FormPresentation from './presentation';
import { PAST_MESSAGE, reminderFormSchema, type ReminderFormSchema } from './schema';
import type { IFormPresentation } from './types';

const SAVE_FAILED = 'Não foi possível salvar. Verifique a conexão e tente de novo.';

export default function FormContainer() {
  const { id } = useParams();
  const editing = Boolean(id);
  const navigate = useNavigate();
  const { user } = useSession();
  const { notify } = useLayout();
  const { performRequestWithHandlers } = useRequestHandler();
  const singleFlight = useSingleFlight();
  const { create, update, remove } = useReminderMutations();
  const existing = useReminder(id);
  const [submitting, setSubmitting] = useState(false);
  const [zoneOpen, setZoneOpen] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const original = existing.data;
  const initial = useMemo<ReminderFormSchema>(() => {
    if (original) {
      return {
        title: original.title,
        note: original.note ?? undefined,
        when: isoToLocalInput(original.dueAt, original.timezone),
        timezone: original.timezone,
        // O formulário ainda não edita intervalo: mostra "Não repete" e, sem mudança, não envia a repetição.
        recurrence: original.recurrence && original.recurrence.freq !== 'interval' ? original.recurrence.freq : 'none',
      };
    }
    return {
      title: '',
      note: undefined,
      when: nextFullHourLocal(user!.timezone, new Date()),
      timezone: user!.timezone,
      recurrence: 'none',
    };
  }, [original, user]);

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

  const [title, note, timezone, recurrence] = useWatch({ control, name: ['title', 'note', 'timezone', 'recurrence'] });

  const zones = useMemo(() => {
    const names = Intl.supportedValuesOf('timeZone');
    const all = names.includes(timezone) ? names : [timezone, ...names];
    return all.map((zone) => ({ value: zone, label: zone }));
  }, [timezone]);

  const toBody = (values: ReminderFormSchema): ICreateReminder => ({
    title: values.title,
    ...(values.note !== undefined && { note: values.note }),
    dueAt: localInputToIso(values.when, values.timezone),
    timezone: values.timezone,
    recurrence: toRecurrenceBody(values.recurrence),
  });

  /** Só o que mudou vai no PATCH; limpar a nota envia null. */
  const toPatch = (values: ReminderFormSchema): Partial<ICreateReminder> => {
    const body = toBody(values);
    const patch: Partial<ICreateReminder> = {};
    if (body.title !== original!.title) patch.title = body.title;
    if ((body.note ?? null) !== original!.note) patch.note = body.note ?? null;
    if (body.dueAt !== original!.dueAt) patch.dueAt = body.dueAt;
    if (body.timezone !== original!.timezone) patch.timezone = body.timezone;
    if (values.recurrence !== initial.recurrence) patch.recurrence = body.recurrence;
    return patch;
  };

  const submit = handleSubmit((values) =>
    performRequestWithHandlers({
      setCustomLoader: setSubmitting,
      showErrorMessage: false,
      onRequest: async () => {
        if (editing) {
          const patch = toPatch(values);
          if (Object.keys(patch).length > 0) await update.mutateAsync({ id: id!, body: patch });
        } else {
          await create.mutateAsync(toBody(values));
        }
        notify({ kind: 'success', message: editing ? 'Lembrete salvo.' : 'Lembrete criado.' });
        void navigate('/');
      },
      onError: async (error) => {
        executeOnServerError(error, (res) => {
          if (res.statusCode === 422 && res.message === PAST_MESSAGE) setError('when', { message: res.message });
          else notify({ kind: 'error', message: res.statusCode === 0 ? SAVE_FAILED : res.message });
        });
      },
    }),
  );

  const props: IFormPresentation = {
    values: { timezone, recurring: Boolean(original?.recurrence) || recurrence !== 'none' },
    errors: {
      title: errors.title?.message,
      note: errors.note?.message,
      when: errors.when?.message,
      timezone: errors.timezone?.message,
    },
    submitting,
    editing,
    loading: editing && existing.isLoading,
    loadError: editing && existing.isError,
    onSubmit: () => void singleFlight(() => submit()),
    onCancel: () => void navigate(-1),
    onDelete: editing ? () => setConfirmingDelete(true) : undefined,
    register,
    control,
    titleCount: charCount(title ?? ''),
    noteCount: charCount(note ?? ''),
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
