import { afterEach, describe, expect, it, vi } from 'vitest';
import { IPHONE_UA, installPushEnvironment } from '@/test/push-fakes';
import { isIos, isStandalone, supportsPush } from './platform';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('isIos', () => {
  it('reconhece iPhone, iPad e iPod pelo user agent', () => {
    expect(isIos(IPHONE_UA)).toBe(true);
    expect(isIos('Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X) AppleWebKit/605.1.15')).toBe(true);
    expect(isIos('Mozilla/5.0 (iPod touch; CPU iPhone OS 15_0 like Mac OS X)')).toBe(true);
  });
  it('Android e desktop não são iOS', () => {
    expect(isIos('Mozilla/5.0 (Linux; Android 14) Chrome/126 Mobile Safari/537.36')).toBe(false);
    expect(isIos('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126 Safari/537.36')).toBe(false);
  });
});

describe('isStandalone', () => {
  it('navigator.standalone === true conta como instalado (iOS)', () => {
    installPushEnvironment({ standalone: true });
    expect(isStandalone()).toBe(true);
  });
  it('display-mode standalone conta como instalado (Android/desktop)', () => {
    installPushEnvironment({});
    Reflect.deleteProperty(navigator, 'standalone');
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(display-mode: standalone)', media: query }));
    expect(isStandalone()).toBe(true);
  });
  it('no navegador comum não é instalado', () => {
    installPushEnvironment({ standalone: false });
    expect(isStandalone()).toBe(false);
  });
});

describe('supportsPush', () => {
  it('exige service worker, PushManager e Notification', () => {
    installPushEnvironment({});
    expect(supportsPush()).toBe(true);
    installPushEnvironment({ supported: false });
    expect(supportsPush()).toBe(false);
  });
});
