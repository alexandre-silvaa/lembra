import { renderHook, act } from '@testing-library/react';
import { AxiosError } from 'axios';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import LayoutProvider from '@/shared/context/layout/layout-provider';
import { useLayout } from '@/shared/context/layout/use-layout';
import { useRequestHandler } from './use-request-handler';

const wrapper = ({ children }: { children: ReactNode }) => <LayoutProvider>{children}</LayoutProvider>;

function setup() {
  return renderHook(() => ({ handler: useRequestHandler(), layout: useLayout() }), { wrapper });
}

describe('useRequestHandler', () => {
  it('sucesso chama onRequest e onFinish, e o loader volta ao normal', async () => {
    const onRequest = vi.fn(async () => undefined);
    const onFinish = vi.fn(async () => undefined);
    const { result } = setup();
    await act(() => result.current.handler.performRequestWithHandlers({ onRequest, onFinish }));
    expect(onRequest).toHaveBeenCalledOnce();
    expect(onFinish).toHaveBeenCalledOnce();
    expect(result.current.layout.loading).toBe(false);
  });

  it('erro de rede notifica com a mensagem padrão e ainda chama onFinish', async () => {
    const onFinish = vi.fn(async () => undefined);
    const { result } = setup();
    await act(() =>
      result.current.handler.performRequestWithHandlers({
        onRequest: async () => {
          throw new AxiosError('Network Error', 'ERR_NETWORK');
        },
        onFinish,
      }),
    );
    expect(result.current.layout.toasts.map((t) => t.message)).toEqual([
      'Não foi possível conectar. Verifique a conexão e tente de novo.',
    ]);
    expect(onFinish).toHaveBeenCalledOnce();
  });

  it('showErrorMessage: false não notifica, mas chama onError', async () => {
    const onError = vi.fn(async () => undefined);
    const { result } = setup();
    await act(() =>
      result.current.handler.performRequestWithHandlers({
        showErrorMessage: false,
        onRequest: async () => {
          throw new Error('x');
        },
        onError,
      }),
    );
    expect(result.current.layout.toasts).toHaveLength(0);
    expect(onError).toHaveBeenCalledOnce();
  });

  it('setCustomLoader recebe true e depois false, e o loader global não é usado', async () => {
    const setCustomLoader = vi.fn();
    const { result } = setup();
    await act(() =>
      result.current.handler.performRequestWithHandlers({ setCustomLoader, onRequest: async () => undefined }),
    );
    expect(setCustomLoader.mock.calls).toEqual([[true], [false]]);
    expect(result.current.layout.loading).toBe(false);
  });
});
