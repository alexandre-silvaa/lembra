import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['**/dist/**', '**/node_modules/**', '.superpowers/**', 'apps/web/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    // JavaScript puro, sem o TypeScript para conhecer o que o Node oferece.
    files: ['deploy/**/*.mjs'],
    languageOptions: { globals: { URL: 'readonly', fetch: 'readonly', setTimeout: 'readonly', process: 'readonly', Buffer: 'readonly' } },
  },
);
