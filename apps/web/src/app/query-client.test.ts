import { AxiosError, AxiosHeaders, type AxiosResponse } from 'axios';
import { onlineManager } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { createQueryClient } from './query-client';

function apiError(status: number) {
  const response = { status, data: {}, headers: new AxiosHeaders(), statusText: '', config: { headers: new AxiosHeaders() } } as AxiosResponse;
  return new AxiosError('x', String(status), undefined, undefined, response);
}

describe('createQueryClient', () => {
  it('mutation que falha com 500 notifica uma vez, com mensagem segura', async () => {
    const notify = vi.fn();
    const client = createQueryClient(notify);
    await client
      .getMutationCache()
      .build(client, { mutationFn: async () => Promise.reject(apiError(500)) })
      .execute(undefined)
      .catch(() => undefined);
    expect(notify).toHaveBeenCalledOnce();
    expect(notify).toHaveBeenCalledWith({ kind: 'error', message: 'Algo deu errado do nosso lado. Tente de novo.' });
  });

  it('401 não notifica: a sessão é tratada pelo cliente HTTP', async () => {
    const notify = vi.fn();
    const client = createQueryClient(notify);
    await client.fetchQuery({ queryKey: ['x'], queryFn: () => Promise.reject(apiError(401)), retry: false }).catch(() => undefined);
    expect(notify).not.toHaveBeenCalled();
  });

  it('mutation com meta.silent não notifica (a tela mostra o erro no campo)', async () => {
    const notify = vi.fn();
    const client = createQueryClient(notify);
    await client
      .getMutationCache()
      .build(client, { mutationFn: async () => Promise.reject(apiError(422)), meta: { silent: true } })
      .execute(undefined)
      .catch(() => undefined);
    expect(notify).not.toHaveBeenCalled();
  });

  it('sem rede a mutation falha na hora, em vez de ficar pausada, e avisa', async () => {
    const notify = vi.fn();
    const client = createQueryClient(notify);
    onlineManager.setOnline(false);
    try {
      const run = client
        .getMutationCache()
        .build(client, { mutationFn: async () => Promise.reject(new AxiosError('Network Error', 'ERR_NETWORK')) })
        .execute(undefined)
        .then(() => 'terminou', () => 'falhou');
      const outcome = await Promise.race([run, new Promise((resolve) => setTimeout(() => resolve('pausada'), 800))]);
      expect(outcome).toBe('falhou');
      expect(notify).toHaveBeenCalledOnce();
    } finally {
      onlineManager.setOnline(true);
    }
  });
});
