import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('config', () => {
  it('usa /api como base da API quando VITE_API_URL não está definida', async () => {
    vi.stubEnv('VITE_API_URL', '');
    const { default: config } = await import('./index');
    expect(config.API.BASE_URL).toBe('/api');
  });

  it('respeita VITE_API_URL quando definida', async () => {
    vi.stubEnv('VITE_API_URL', 'https://api.exemplo.com');
    const { default: config } = await import('./index');
    expect(config.API.BASE_URL).toBe('https://api.exemplo.com');
  });
});
