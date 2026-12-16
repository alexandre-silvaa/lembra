import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import Sheet from './index';

function Harness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Abrir</button>
      <Sheet open={open} title="Adiar" onClose={() => setOpen(false)}>
        <button>10 min</button>
        <button>1 hora</button>
      </Sheet>
    </>
  );
}

describe('Sheet', () => {
  it('abre como diálogo modal com foco dentro, prende o Tab e devolve o foco ao fechar com Esc', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const opener = screen.getByRole('button', { name: 'Abrir' });
    await user.click(opener);

    const dialog = screen.getByRole('dialog', { name: 'Adiar' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toContainElement(document.activeElement as HTMLElement);

    for (let i = 0; i < 6; i++) {
      await user.tab();
      expect(dialog).toContainElement(document.activeElement as HTMLElement);
    }

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it('toque no fundo escurecido fecha; toque dentro da folha não', async () => {
    const onClose = vi.fn();
    render(
      <Sheet open title='T' onClose={onClose}>
        <button>dentro</button>
      </Sheet>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'dentro' }));
    expect(onClose).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('dialog').parentElement!);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('fechado não renderiza nada', () => {
    render(
      <Sheet open={false} title="Adiar" onClose={() => undefined}>
        <p>conteúdo</p>
      </Sheet>,
    );
    expect(screen.queryByText('conteúdo')).not.toBeInTheDocument();
  });
});
