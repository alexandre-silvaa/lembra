import { afterEach, describe, expect, it, vi } from 'vitest';
import { existingRegistration, getRegistration } from './registration';

const stub = (value: object) => Object.defineProperty(navigator, 'serviceWorker', { value, configurable: true });
afterEach(() => {
  vi.useRealTimers();
  Reflect.deleteProperty(navigator, 'serviceWorker');
});

describe('getRegistration', () => {
  it('desiste depois de 10 s se o service worker nunca fica pronto', async () => {
    vi.useFakeTimers();
    stub({ ready: new Promise(() => undefined) });
    const outcome = vi.fn();
    getRegistration().catch(outcome);
    await vi.advanceTimersByTimeAsync(9_900);
    expect(outcome).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    expect(outcome).toHaveBeenCalledWith(expect.any(Error));
  });

  it('devolve o registro quando fica pronto e null sem suporte', async () => {
    expect(await getRegistration()).toBeNull();
    const registration = {};
    stub({ ready: Promise.resolve(registration) });
    expect(await getRegistration()).toBe(registration);
  });
});

it('existingRegistration não espera o service worker ficar pronto: sem registro é null na hora', async () => {
  stub({ ready: new Promise(() => undefined), getRegistration: async () => undefined });
  expect(await existingRegistration()).toBeNull();
});
