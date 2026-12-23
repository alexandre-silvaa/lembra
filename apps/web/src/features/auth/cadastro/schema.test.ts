import { describe, expect, it } from 'vitest';
import { cadastroSchema } from './schema';

const ok = { email: 'ana@exemplo.com', password: 'Senha-bem-longa-1', confirmPassword: 'Senha-bem-longa-1' };

describe('cadastroSchema', () => {
  it('aceita dados válidos', async () => {
    await expect(cadastroSchema.isValid(ok)).resolves.toBe(true);
  });
  it('senha de 9 caracteres é recusada e de 10 passa', async () => {
    await expect(cadastroSchema.validate({ ...ok, password: 'Senha-lo1', confirmPassword: 'Senha-lo1' })).rejects.toThrow(
      'A senha precisa de pelo menos 10 caracteres.',
    );
    await expect(cadastroSchema.isValid({ ...ok, password: 'Senha-lon1', confirmPassword: 'Senha-lon1' })).resolves.toBe(true);
  });
  it('senha acima de 256 caracteres é recusada', async () => {
    const long = 'a'.repeat(257);
    await expect(cadastroSchema.isValid({ ...ok, password: long, confirmPassword: long })).resolves.toBe(false);
  });
  it('confirmação diferente é recusada', async () => {
    await expect(cadastroSchema.validate({ ...ok, confirmPassword: 'outra-senha-longa' })).rejects.toThrow('As senhas não conferem.');
  });
});
