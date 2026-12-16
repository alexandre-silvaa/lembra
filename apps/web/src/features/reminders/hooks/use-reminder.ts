import { useQuery } from '@tanstack/react-query';
import { useSession } from '@/features/auth';
import { remindersApi } from '../api';
import { remindersKeys } from './keys';

export function useReminder(id: string | undefined) {
  const { user } = useSession();
  return useQuery({
    queryKey: [...remindersKeys.all(user!.id), 'one', id],
    queryFn: () => remindersApi.get(id!),
    enabled: Boolean(id),
  });
}
