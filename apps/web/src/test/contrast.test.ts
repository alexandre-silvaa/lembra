import { expect, it } from 'vitest';
import { contrastRatio } from './contrast';

it('calcula a razão WCAG (preto no branco é 21; igual é 1)', () => {
  expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 1);
  expect(contrastRatio('#336699', '#336699')).toBeCloseTo(1, 5);
  expect(contrastRatio('#777777', '#ffffff')).toBeCloseTo(4.48, 1); // referência conhecida
});
