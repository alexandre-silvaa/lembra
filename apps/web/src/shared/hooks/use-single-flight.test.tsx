import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useSingleFlight } from './use-single-flight';

describe('useSingleFlight', () => {
  it('ignora o segundo disparo enquanto o primeiro roda e libera depois', async () => {
    const { result } = renderHook(() => useSingleFlight());
    let calls = 0;
    let release: () => void = () => undefined;
    const slow = () => new Promise<void>((resolve) => { calls++; release = resolve; });
    let first!: Promise<void>;
    act(() => { first = result.current(slow); });
    await act(() => result.current(slow));
    expect(calls).toBe(1);
    await act(async () => { release(); await first; });
    await act(() => result.current(async () => { calls++; }));
    expect(calls).toBe(2);
  });
});
