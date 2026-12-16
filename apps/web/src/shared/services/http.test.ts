import { delay, http as mswHttp, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { server } from '@/test/server';

type HttpModule = typeof import('./http');

async function freshHttp(): Promise<HttpModule> {
  vi.resetModules();
  return import('./http');
}

beforeEach(() => {
  document.cookie = 'csrf=token-csrf; path=/';
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('CSRF', () => {
  it('toda requisição que não é GET leva x-csrf-token igual ao cookie csrf', async () => {
    const seen: (string | null)[] = [];
    server.use(
      mswHttp.post('/api/reminders', ({ request }) => {
        seen.push(request.headers.get('x-csrf-token'));
        return HttpResponse.json({ ok: true });
      }),
      mswHttp.get('/api/me', ({ request }) => {
        seen.push(request.headers.get('x-csrf-token'));
        return HttpResponse.json({ ok: true });
      }),
    );
    const { http } = await freshHttp();
    await http.post('/reminders', {});
    await http.get('/me');
    expect(seen[0]).toBe('token-csrf');
    expect(seen[1]).toBeNull();
  });
});

describe('refresh em voo único', () => {
  function sessionServer(options: { refreshStatus?: number } = {}) {
    const counts = { refresh: 0, list: 0 };
    let valid = false;
    server.use(
      mswHttp.get('/api/reminders', async () => {
        counts.list++;
        await delay(20);
        return valid ? HttpResponse.json({ items: [], nextCursor: null }) : new HttpResponse(null, { status: 401 });
      }),
      mswHttp.post('/api/auth/refresh', async () => {
        counts.refresh++;
        await delay(50);
        if (options.refreshStatus && options.refreshStatus !== 200) {
          return new HttpResponse(null, { status: options.refreshStatus });
        }
        valid = true;
        return HttpResponse.json({ ok: true });
      }),
    );
    return counts;
  }

  it('três requisições que recebem 401 juntas disparam um único refresh e as três funcionam', async () => {
    const counts = sessionServer();
    const { http } = await freshHttp();
    const results = await Promise.all([http.get('/reminders'), http.get('/reminders'), http.get('/reminders')]);
    expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(counts.refresh).toBe(1);
  });

  it('se o refresh também dá 401: sem laço, a sessão é encerrada uma vez e as três rejeitam', async () => {
    const counts = sessionServer({ refreshStatus: 401 });
    const { http } = await freshHttp();
    const { onSessionExpired } = await import('./session-events');
    const expired = vi.fn();
    onSessionExpired(expired);
    const results = await Promise.allSettled([http.get('/reminders'), http.get('/reminders'), http.get('/reminders')]);
    expect(results.every((r) => r.status === 'rejected')).toBe(true);
    expect(counts.refresh).toBe(1);
    expect(counts.list).toBe(3); // cada uma tentou uma vez só, sem repetir
    expect(expired).toHaveBeenCalledTimes(1);
  });

  it('401 em login e em cadastro é erro comum: não tenta refresh', async () => {
    const counts = sessionServer();
    server.use(mswHttp.post('/api/auth/login', () => new HttpResponse(null, { status: 401 })));
    const { http } = await freshHttp();
    await expect(http.post('/auth/login', {})).rejects.toMatchObject({ response: { status: 401 } });
    expect(counts.refresh).toBe(0);
  });

  it('erro de rede no refresh não encerra a sessão', async () => {
    sessionServer();
    server.use(mswHttp.post('/api/auth/refresh', () => HttpResponse.error()));
    const { http } = await freshHttp();
    const { onSessionExpired } = await import('./session-events');
    const expired = vi.fn();
    onSessionExpired(expired);
    await expect(http.get('/reminders')).rejects.toBeTruthy();
    expect(expired).not.toHaveBeenCalled();
  });

  it('duas abas: quem pega a trava depois de um refresh recente não chama o refresh de novo', async () => {
    const counts = sessionServer();
    // Trava compartilhada entre os dois módulos (as duas "abas"), com fila.
    let tail: Promise<unknown> = Promise.resolve();
    vi.stubGlobal('navigator', {
      ...navigator,
      locks: {
        request: (_name: string, fn: () => Promise<unknown>) => {
          const run = tail.then(fn, fn);
          tail = run.catch(() => undefined);
          return run;
        },
      },
    });
    const tabA = await freshHttp();
    const tabB = await freshHttp();
    const [a, b] = await Promise.all([tabA.http.get('/reminders'), tabB.http.get('/reminders')]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(counts.refresh).toBe(1);
  });
});
