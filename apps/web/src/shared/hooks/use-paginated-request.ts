import { useInfiniteQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import type { IPageApi } from '@/shared/@types/api';

type IOptions<T> = {
  queryKey: QueryKey;
  /** Recebe o cursor da página (indefinido na primeira) e devolve a página. */
  fetchPage: (cursor?: string) => Promise<IPageApi<T>>;
};

/** Contrato do usePaginatedRequest do manual, sobre useInfiniteQuery. */
export function usePaginatedRequest<T>({ queryKey, fetchPage }: IOptions<T>) {
  const client = useQueryClient();
  const query = useInfiniteQuery({
    queryKey,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => fetchPage(pageParam),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

  const items = query.data?.pages.flatMap((page) => page.items) ?? [];
  return {
    items,
    totalItems: items.length,
    loading: query.isLoading || query.isFetchingNextPage,
    error: query.isError,
    hasMore: query.hasNextPage,
    loadNextPage: async () => {
      if (query.hasNextPage && !query.isFetchingNextPage) await query.fetchNextPage();
    },
    loadFirstPage: async () => {
      await query.refetch();
    },
    reset: async () => {
      await client.resetQueries({ queryKey });
    },
  };
}
