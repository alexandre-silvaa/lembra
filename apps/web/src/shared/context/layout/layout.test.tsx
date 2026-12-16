import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ToastRegion from '@/shared/components/toast-region';
import LayoutProvider from './layout-provider';
import { useLayout } from './use-layout';

function Trigger() {
  const { notify, loading, setLoading } = useLayout();
  return (
    <>
      <button onClick={() => notify({ kind: 'success', message: 'Lembrete criado.' })}>ok</button>
      <button onClick={() => notify({ kind: 'error', message: 'Não foi possível salvar.' })}>erro</button>
      <button onClick={() => setLoading(true)}>carregar</button>
      <p>{loading ? 'carregando' : 'parado'}</p>
    </>
  );
}

const setup = () =>
  render(
    <LayoutProvider>
      <Trigger />
      <ToastRegion />
    </LayoutProvider>,
  );

afterEach(() => vi.useRealTimers());

describe('layout', () => {
  it('sucesso é anunciado em região de status e some sozinho em 5 segundos', () => {
    vi.useFakeTimers();
    setup();
    act(() => screen.getByText('ok').click());
    expect(screen.getByRole('status')).toHaveTextContent('Lembrete criado.');
    act(() => vi.advanceTimersByTime(5001));
    expect(screen.getByRole('status')).not.toHaveTextContent('Lembrete criado.');
  });

  it('erro usa role=alert', () => {
    setup();
    act(() => screen.getByText('erro').click());
    expect(screen.getByRole('alert')).toHaveTextContent('Não foi possível salvar.');
  });

  it('controla o estado de carregamento', () => {
    setup();
    expect(screen.getByText('parado')).toBeInTheDocument();
    act(() => screen.getByText('carregar').click());
    expect(screen.getByText('carregando')).toBeInTheDocument();
  });
});
