import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import DeleteConfirm from './delete-confirm';

describe('DeleteConfirm', () => {
  it('pergunta, confirma e cancela', async () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(<DeleteConfirm open recurring={false} onConfirm={onConfirm} onCancel={onCancel} />);
    expect(screen.getByText('Excluir este lembrete? Não dá para desfazer.')).toBeInTheDocument();
    expect(screen.queryByText(/A repetição também termina/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(onCancel).toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Excluir' }));
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it('em série recorrente avisa que a repetição também termina', () => {
    render(<DeleteConfirm open recurring onConfirm={() => undefined} onCancel={() => undefined} />);
    expect(screen.getByText(/A repetição também termina\./)).toBeInTheDocument();
  });
});
