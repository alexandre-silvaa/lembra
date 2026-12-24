import { useQuery } from '@tanstack/react-query';
import { useSession } from '@/features/auth';
import { remindersApi } from '../api';
import { remindersKeys } from './keys';

export function useReminder(id: string | undefined) {
  const { user } = useSession();
  return useQuery({
    queryKey: remindersKeys.one(user!.id, id),
    queryFn: () => remindersApi.get(id!),
    enabled: Boolean(id),
    gcTime: 0, // ao fechar o formulário, esquece: reabrir busca o atual, em vez de mostrar o antigo e trocar no meio da edição
  });
}
