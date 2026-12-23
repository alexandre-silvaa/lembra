import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createWrapper } from '@/test/wrapper';
import { remindersKeys } from './keys';
import { useRemoteChanges } from './use-remote-changes';

let container: EventTarget;
beforeEach(() => {
  vi.useFakeTimers();
  container = new EventTarget();
  Object.defineProperty(navigator, 'serviceWorker', { value: container, configurable: true });
});
afterEach(() => {
  vi.useRealTimers();
  Reflect.deleteProperty(navigator, 'serviceWorker');
});
const say = (data: unknown) => act(() => void container.dispatchEvent(new MessageEvent('message', { data })));

describe('useRemoteChanges', () => {
  it('invalida os lembretes do usuário na hora e de novo 3 s depois (o worker ainda pode estar gravando)', () => {
    const { wrapper, queryClient } = createWrapper();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    renderHook(() => useRemoteChanges(), { wrapper });
    say({ type: 'REMINDERS_CHANGED' });
    expect(invalidate).toHaveBeenCalledExactlyOnceWith({ queryKey: remindersKeys.all('u1') });
    act(() => void vi.advanceTimersByTime(3_000));
    expect(invalidate).toHaveBeenCalledTimes(2);
  });

  it('ignora outras mensagens e para de ouvir ao desmontar', () => {
    const { wrapper, queryClient } = createWrapper();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    const { unmount } = renderHook(() => useRemoteChanges(), { wrapper });
    say({ type: 'OUTRA' });
    say(null);
    expect(invalidate).not.toHaveBeenCalled();
    say({ type: 'REMINDERS_CHANGED' });
    unmount();
    act(() => void vi.advanceTimersByTime(3_000));
    say({ type: 'REMINDERS_CHANGED' });
    expect(invalidate).toHaveBeenCalledOnce();
  });

  it('sem service worker não quebra', () => {
    Reflect.deleteProperty(navigator, 'serviceWorker');
    expect(() => renderHook(() => useRemoteChanges(), { wrapper: createWrapper().wrapper })).not.toThrow();
  });
});
