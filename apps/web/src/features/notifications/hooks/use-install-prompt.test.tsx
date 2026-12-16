import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { installPushEnvironment } from '@/test/push-fakes';
import { useInstallPrompt } from './use-install-prompt';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const installEvent = (outcome: 'accepted' | 'dismissed' = 'accepted') => {
  const event = new Event('beforeinstallprompt', { cancelable: true }) as Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
  event.prompt = vi.fn(async () => undefined);
  event.userChoice = Promise.resolve({ outcome });
  return event;
};

describe('useInstallPrompt', () => {
  it('só pode instalar depois do beforeinstallprompt, e install() mostra o diálogo do navegador', async () => {
    installPushEnvironment({});
    const { result } = renderHook(() => useInstallPrompt());
    expect(result.current.canInstall).toBe(false);
    const event = installEvent();
    act(() => void window.dispatchEvent(event));
    expect(event.defaultPrevented).toBe(true);
    expect(result.current.canInstall).toBe(true);
    await act(() => result.current.install());
    expect(event.prompt).toHaveBeenCalledOnce();
    expect(result.current.canInstall).toBe(false); // o evento só vale uma vez
  });

  it('já instalado (standalone) ou depois de appinstalled, installed é true', () => {
    installPushEnvironment({ standalone: true });
    expect(renderHook(() => useInstallPrompt()).result.current.installed).toBe(true);
    vi.unstubAllGlobals();
    installPushEnvironment({ standalone: false });
    const { result } = renderHook(() => useInstallPrompt());
    expect(result.current.installed).toBe(false);
    act(() => void window.dispatchEvent(new Event('appinstalled')));
    expect(result.current.installed).toBe(true);
  });
});
