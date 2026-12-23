import { describe, expect, it } from 'vitest';
import { checkPassword } from './password-rules';

const missing = (value: string) => checkPassword(value).filter((rule) => !rule.met).map((rule) => rule.id);

describe('checkPassword', () => {
  it.each([
    ['senha-bem-longa-1', ['upper']],
    ['SENHA-BEM-LONGA-1', ['lower']],
    ['Senha-bem-longa', ['digit']],
    ['SenhaBemLonga1', ['special']],
    ['Senha bem longa 1', ['special']],
    ['Senha-1', ['length']],
    ['Árvore-verde-1', []],
    ['', ['length', 'upper', 'lower', 'digit', 'special']],
  ])('%j: falta %j', (value, expected) => {
    expect(missing(value)).toEqual(expected);
  });
});
