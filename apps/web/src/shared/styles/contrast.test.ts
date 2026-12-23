import { describe, expect, it } from 'vitest';
import { contrastRatio } from '@/test/contrast';
import css from './index.css?raw';

// Código-fonte de todos os componentes, para conferir o uso de classes (sem depender de módulos do Node).
const sources = import.meta.glob<string>('/src/**/*.tsx', { query: '?raw', import: 'default', eager: true });

/** Pega as variáveis --lembra-* de um bloco do CSS (o claro em :root, o escuro dentro do @media). */
function tokens(block: string): Record<string, string> {
  return Object.fromEntries([...block.matchAll(/--lembra-([a-z-]+):\s*(#[0-9a-fA-F]{6})/g)].map((m) => [m[1]!, m[2]!]));
}
const dark = css.slice(css.indexOf('@media (prefers-color-scheme: dark)'), css.indexOf('@theme'));
const light = css.slice(0, css.indexOf('@media (prefers-color-scheme: dark)'));
const themes = { claro: tokens(light), escuro: tokens(dark) };

const AA_TEXT = 4.5;
const AA_UI = 3;

describe.each(Object.entries(themes))('tema %s', (_name, t) => {
  it('tem todos os tokens', () => {
    for (const key of ['primary', 'on-primary', 'background', 'surface', 'text', 'text-muted', 'accent', 'on-accent', 'success', 'error']) {
      expect(t[key], key).toBeDefined();
    }
  });

  it.each([
    ['text', 'background'],
    ['text', 'surface'],
    ['text-muted', 'background'],
    ['text-muted', 'surface'],
    ['on-primary', 'primary'], // texto do botão principal
    ['background', 'error'], // texto do botão de excluir
    ['on-accent', 'accent'], // selo "Atrasado"
    ['error', 'background'],
    ['success', 'background'],
    ['primary', 'background'], // link
    ['primary', 'surface'],
    ['text', 'morning'], // faixas do dia
    ['text', 'afternoon'],
    ['on-night', 'night'],
  ])('%s sobre %s passa AA de texto (4,5)', (fg, bg) => {
    expect(contrastRatio(t[fg]!, t[bg]!)).toBeGreaterThanOrEqual(AA_TEXT);
  });

  it.each([
    ['primary', 'background'], // anel de foco
    ['primary', 'surface'],
    ['control', 'background'], // borda dos campos e do círculo
    ['control', 'surface'],
  ])('%s sobre %s passa AA de componente (3)', (fg, bg) => {
    expect(contrastRatio(t[fg]!, t[bg]!)).toBeGreaterThanOrEqual(AA_UI);
  });
});

describe('accent', () => {
  it('nunca é cor de texto: nenhum .tsx usa text-accent', () => {
    const offenders = Object.entries(sources)
      .filter(([path, code]) => !path.endsWith('.test.tsx') && /text-accent/.test(code))
      .map(([path]) => path);
    expect(Object.keys(sources).length).toBeGreaterThan(20); // a busca realmente achou os componentes
    expect(offenders).toEqual([]);
  });
});

describe('o CSS declara os dois temas', () => {
  it('liga color-scheme claro e escuro', () => {
    expect(css).toMatch(/color-scheme:\s*light dark/);
  });
});
