import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useSession } from '@/features/auth';
import type { IReminderApi } from '@/shared/@types/api';
import { remindersApi } from '../api';
import type { ICreateReminder } from '../types';
import { remindersKeys } from './keys';

type IContext = { previous?: IReminderApi[] };

export function useReminderMutations() {
  const client = useQueryClient();
  const { user } = useSession();
  const userId = user!.id;
  const pendingKey = remindersKeys.pending(userId);

  const refresh = () => {
    void client.invalidateQueries({ queryKey: remindersKeys.history(userId) }); // só busca já se estiver na tela
    // refetchType "all": a lista da tela inicial está desmontada enquanto o formulário salva; ela precisa estar fresca ao voltar.
    return client.invalidateQueries({ queryKey: pendingKey, refetchType: 'all' });
  };

  /** Atualização otimista da lista de pendentes; volta ao estado anterior se a API falhar. */
  const optimistic = (change: (items: IReminderApi[]) => IReminderApi[]) => async (): Promise<IContext> => {
    await client.cancelQueries({ queryKey: pendingKey });
    const previous = client.getQueryData<IReminderApi[]>(pendingKey);
    if (previous) client.setQueryData(pendingKey, change(previous));
    return { previous };
  };
  const rollback = (_error: unknown, _vars: unknown, context: IContext | undefined) => {
    if (context?.previous) client.setQueryData(pendingKey, context.previous);
  };

  return {
    create: useMutation({
      mutationFn: (body: ICreateReminder) => remindersApi.create(body),
      meta: { silent: true }, // o formulário mostra o erro no campo ou no aviso de salvar
      onSettled: refresh,
    }),
    update: useMutation({
      mutationFn: ({ id, body }: { id: string; body: Partial<ICreateReminder> }) => remindersApi.update(id, body),
      meta: { silent: true },
      onSettled: refresh,
    }),
    complete: useMutation<IReminderApi, unknown, string, IContext>({
      mutationFn: (id) => remindersApi.complete(id),
      onMutate: (id) => optimistic((items) => items.filter((item) => item.id !== id))(),
      onError: rollback,
      onSettled: refresh,
    }),
    snooze: useMutation<IReminderApi, unknown, { id: string; minutes: number }, IContext>({
      mutationFn: ({ id, minutes }) => remindersApi.snooze(id, minutes),
      onMutate: ({ id, minutes }) =>
        optimistic((items) =>
          items.map((item) =>
            item.id === id
              ? { ...item, status: 'pending', notifyAt: new Date(Date.now() + minutes * 60_000).toISOString() }
              : item,
          ),
        )(),
      onError: rollback,
      onSettled: refresh,
    }),
    remove: useMutation<void, unknown, string, IContext>({
      mutationFn: (id) => remindersApi.remove(id),
      onMutate: (id) => optimistic((items) => items.filter((item) => item.id !== id))(),
      onError: rollback,
      onSettled: refresh,
    }),
  };
}
