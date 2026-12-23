import { beforeEach, describe, expect, it, vi } from 'vitest';
import { handleNotificationClick, handlePush } from './handlers';
import type { IShowOptions } from './types';

const newShow = () => vi.fn<(title: string, options: IShowOptions) => Promise<void>>(async () => undefined);

const announce = vi.fn(async () => undefined);
beforeEach(() => announce.mockClear());

const payload = {
  reminderId: 'r1',
  title: 'Ligar para o dentista',
  body: 'Agora, às 14:30',
  actionToken: 'tok.en.sig',
  actions: [
    { action: 'snooze', title: 'Adiar 10 min' },
    { action: 'complete', title: 'Concluir' },
  ],
};

const makeDeps = (response: () => Promise<Response> = async () => new Response('{}', { status: 200 })) => ({
  fetch: vi.fn(response) as unknown as typeof fetch & ReturnType<typeof vi.fn>,
  apiBase: '/api',
  focusOrOpen: vi.fn(async () => undefined),
  show: newShow(),
  announce: vi.fn(async () => undefined),
});
const click = (action: string, data: object = { reminderId: 'r1', actionToken: 'tok.en.sig' }) => ({ action, data });

describe('handlePush', () => {
  it('mostra título, corpo, tag do lembrete, as duas ações e o token nos dados', async () => {
    const show = newShow();
    await handlePush(payload, { show, announce });
    expect(show).toHaveBeenCalledOnce();
    expect(show).toHaveBeenCalledWith('Ligar para o dentista', {
      body: 'Agora, às 14:30',
      tag: 'r1',
      renotify: true,
      actions: payload.actions,
      data: { reminderId: 'r1', actionToken: 'tok.en.sig' },
    });
  });

  it.each([[null], ['texto solto'], [{ reminderId: 'r1' }], [{ title: '' }], [42], [undefined]])(
    'payload malformado (%j) não lança e não mostra nada',
    async (bad) => {
      const show = newShow();
      await expect(handlePush(bad, { show, announce })).resolves.toBeUndefined();
      expect(show).not.toHaveBeenCalled();
    },
  );

  it('usa a tag do payload (a da série, no intervalo): o aviso novo substitui o anterior e toca de novo', async () => {
    const show = newShow();
    await handlePush({ ...payload, tag: 'serie-1' }, { show, announce });
    expect(show.mock.calls[0]![1]).toMatchObject({ tag: 'serie-1', renotify: true });
    expect(announce).toHaveBeenCalledOnce();
  });

  it('falha ao avisar as abas não impede a notificação', async () => {
    const show = newShow();
    await expect(handlePush(payload, { show, announce: async () => Promise.reject(new Error('x')) })).resolves.toBeUndefined();
    expect(show).toHaveBeenCalledOnce();
  });

  it('ignora ações desconhecidas do payload', async () => {
    const show = newShow();
    await handlePush({ ...payload, actions: [{ action: 'apagar-tudo', title: 'x' }, payload.actions[0]] }, { show, announce });
    expect(show.mock.calls[0]![1].actions).toEqual([payload.actions[0]]);
  });
});

describe('handleNotificationClick', () => {
  it.each([
    ['complete', 'concluir'],
    ['snooze', 'adiar'],
  ])('%s faz um fetch para /api/actions, sem credenciais e sem cookie', async (action) => {
    const deps = makeDeps();
    await handleNotificationClick(click(action), deps);
    expect(deps.fetch).toHaveBeenCalledOnce();
    const [url, init] = deps.fetch.mock.calls[0]!;
    expect(url).toBe('/api/actions');
    expect(init).toMatchObject({ method: 'POST', credentials: 'omit' });
    expect(JSON.parse(init.body as string)).toEqual({ token: 'tok.en.sig', action });
    expect(Object.keys(init.headers as object).map((h) => h.toLowerCase())).toEqual(['content-type']);
    expect(deps.show).not.toHaveBeenCalled();
    expect(deps.focusOrOpen).not.toHaveBeenCalled();
    expect(deps.announce).toHaveBeenCalledOnce(); // a aba aberta se atualiza
  });

  it('409 ao adiar um lembrete já concluído não mostra erro', async () => {
    const deps = makeDeps(async () => new Response('{}', { status: 409 }));
    await handleNotificationClick(click('snooze'), deps);
    expect(deps.show).not.toHaveBeenCalled();
    expect(deps.focusOrOpen).not.toHaveBeenCalled();
  });

  it('401 mostra "Ação expirada" e abre o app', async () => {
    const deps = makeDeps(async () => new Response('{}', { status: 401 }));
    await handleNotificationClick(click('complete'), deps);
    expect(deps.show).toHaveBeenCalledWith('Ação expirada. Abra o lembra.', expect.any(Object));
    expect(deps.announce).not.toHaveBeenCalled();
    expect(deps.focusOrOpen).toHaveBeenCalledWith('/');
  });

  it.each([
    ['snooze', 'Não foi possível adiar. Abra o lembra.'],
    ['complete', 'Não foi possível concluir. Abra o lembra.'],
  ])('erro de rede em %s mostra a mensagem certa e abre o app', async (action, message) => {
    const deps = makeDeps(async () => {
      throw new TypeError('Failed to fetch');
    });
    await handleNotificationClick(click(action), deps);
    expect(deps.show).toHaveBeenCalledWith(message, expect.any(Object));
    expect(deps.focusOrOpen).toHaveBeenCalledWith('/');
  });

  it('erro 500 do servidor tem o mesmo tratamento do erro de rede', async () => {
    const deps = makeDeps(async () => new Response('{}', { status: 500 }));
    await handleNotificationClick(click('snooze'), deps);
    expect(deps.show).toHaveBeenCalledWith('Não foi possível adiar. Abra o lembra.', expect.any(Object));
  });

  it('clique no corpo da notificação abre o app', async () => {
    const deps = makeDeps();
    await handleNotificationClick(click(''), deps);
    expect(deps.focusOrOpen).toHaveBeenCalledWith('/');
    expect(deps.fetch).not.toHaveBeenCalled();
  });

  it('ação sem actionToken não faz fetch e abre o app', async () => {
    const deps = makeDeps();
    await handleNotificationClick(click('complete', { reminderId: 'r1' }), deps);
    expect(deps.fetch).not.toHaveBeenCalled();
    expect(deps.focusOrOpen).toHaveBeenCalledWith('/');
  });
});
