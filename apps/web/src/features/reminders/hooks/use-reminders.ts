import { useQuery } from '@tanstack/react-query';
import { useSession } from '@/features/auth';
import type { IReminderApi } from '@/shared/@types/api';
import { remindersApi } from '../api';
import { remindersKeys } from './keys';

const MAX_PENDING = 500;

async function fetchAllPending(): Promise<IReminderApi[]> {
  const items: IReminderApi[] = [];
  let cursor: string | undefined;
  do {
    const page = await remindersApi.list({ status: 'pending', cursor, limit: 100 });
    items.push(...page.items);
    cursor = page.nextCursor ?? undefined;
  } while (cursor && items.length < MAX_PENDING);
  return items;
}

/** Lista não paginada (fetch único), como o manual prevê para os pendentes. */
export function useReminders() {
  const { user } = useSession();
  return useQuery({ queryKey: remindersKeys.pending(user!.id), queryFn: fetchAllPending });
}
