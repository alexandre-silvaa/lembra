import { useSession } from '@/features/auth';
import { usePaginatedRequest } from '@/shared/hooks';
import type { IReminderApi } from '@/shared/@types/api';
import { remindersApi } from '../api';
import { remindersKeys } from './keys';

const PAGE_SIZE = 20;

export function useHistory() {
  const { user } = useSession();
  return usePaginatedRequest<IReminderApi>({
    queryKey: remindersKeys.history(user!.id),
    fetchPage: (cursor) => remindersApi.list({ status: 'history', cursor, limit: PAGE_SIZE }),
  });
}
