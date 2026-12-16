import { expect, it } from 'vitest';
import { charCount } from './char-count';

it('conta emoji como um caractere', () => {
  expect(charCount('🦷🦷a')).toBe(3);
  expect(charCount('')).toBe(0);
});
