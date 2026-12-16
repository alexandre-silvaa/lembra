import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createWrapper } from '@/test/wrapper';
import { usePaginatedRequest } from './use-paginated-request';

const pages: Record<string, { items: number[]; nextCursor: string | null }> = {
  first: { items: [1, 2], nextCursor: 'p2' },
  p2: { items: [3], nextCursor: null },
};

describe('usePaginatedRequest', () => {
  it('acumula as páginas pelo cursor e informa quando acaba', async () => {
    const seen: (string | undefined)[] = [];
    const { wrapper } = createWrapper();
    const { result } = renderHook(
      () =>
        usePaginatedRequest<number>({
          queryKey: ['paginado'],
          fetchPage: async (cursor) => {
            seen.push(cursor);
            return pages[cursor ?? 'first']!;
          },
        }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.items).toEqual([1, 2]));
    expect(result.current.hasMore).toBe(true);
    await act(() => result.current.loadNextPage());
    await waitFor(() => expect(result.current.items).toEqual([1, 2, 3]));
    expect(result.current.hasMore).toBe(false);
    expect(seen).toEqual([undefined, 'p2']);
  });

  it('reset volta para a primeira página', async () => {
    const { wrapper } = createWrapper();
    const { result } = renderHook(
      () => usePaginatedRequest<number>({ queryKey: ['paginado-2'], fetchPage: async (c) => pages[c ?? 'first']! }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.items).toEqual([1, 2]));
    await act(() => result.current.loadNextPage());
    await waitFor(() => expect(result.current.items).toHaveLength(3));
    await act(() => result.current.reset());
    await waitFor(() => expect(result.current.items).toEqual([1, 2]));
  });
});
