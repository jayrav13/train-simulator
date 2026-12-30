import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['.claude', 'history', 'dist', 'node_modules', '.cache', 'tools/route/.venv', 'public'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  { files: ['tools/**/*.mjs'], languageOptions: { globals: { process: 'readonly', console: 'readonly' } } },
  {
    // The simulation must stay deterministic and runnable without a browser.
    files: ['src/sim/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: ['three', 'three/*', '../render/*', '../ui/*', '../input/*'] }],
      'no-restricted-globals': ['error', 'window', 'document', 'performance', 'fetch', 'requestAnimationFrame'],
      'no-restricted-properties': ['error',
        { object: 'Math', property: 'random' }, { object: 'Date', property: 'now' }],
    },
  },
);
