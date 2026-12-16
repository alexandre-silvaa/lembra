import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { pwaState } from '@/test/pwa-register-stub';
import UpdatePrompt from './index';

afterEach(() => {
  pwaState.needRefresh = false;
});

describe('UpdatePrompt', () => {
  it('sem versão nova não mostra nada', () => {
    render(<UpdatePrompt />);
    expect(screen.queryByText('Nova versão disponível.')).not.toBeInTheDocument();
  });

  it('com versão nova mostra o aviso e Atualizar ativa o novo service worker', async () => {
    pwaState.needRefresh = true;
    const update = vi.fn();
    pwaState.update = update;
    render(<UpdatePrompt />);
    expect(screen.getByText('Nova versão disponível.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Atualizar' }));
    expect(update).toHaveBeenCalledOnce();
  });
});
