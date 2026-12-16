import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import TextField from './index';

describe('TextField', () => {
  it('liga o label ao campo e o erro ao campo por aria-describedby', () => {
    render(<TextField label="E-mail" error="Informe um e-mail válido." />);
    const input = screen.getByLabelText('E-mail');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    const error = screen.getByText('Informe um e-mail válido.');
    expect(input.getAttribute('aria-describedby')).toContain(error.id);
  });

  it('sem erro não marca o campo como inválido', () => {
    render(<TextField label="E-mail" />);
    expect(screen.getByLabelText('E-mail')).not.toHaveAttribute('aria-invalid', 'true');
  });
});
