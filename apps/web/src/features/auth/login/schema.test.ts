import { describe, expect, it } from 'vitest';
import { loginSchema } from './schema';

describe('loginSchema', () => {
  it('exige e-mail válido e senha', async () => {
    await expect(loginSchema.validate({ email: 'nao-e-email', password: 'x' })).rejects.toThrow('Informe um e-mail válido.');
    await expect(loginSchema.validate({ email: 'a@b.com', password: '' })).rejects.toThrow('Informe a senha.');
    await expect(loginSchema.isValid({ email: 'a@b.com', password: 'qualquer' })).resolves.toBe(true);
  });
});
