import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'src-tauri', 'node_modules', 'test-results', 'playwright-report', '.superpowers', 'coverage'] },
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: { parserOptions: { projectService: { allowDefaultProject: ['eslint.config.js'] }, tsconfigRootDir: import.meta.dirname } },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/consistent-type-imports': 'error',
    },
  },
  {
    files: ['src/core/**'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [
          { group: ['@tauri-apps/*'], message: 'core must not depend on Tauri' },
          { group: ['react', 'react-dom', 'react/*', '@tiptap/*', '@tanstack/*'], message: 'core must not depend on UI libraries' },
          { group: ['**/ui/**', '**/platform/**'], message: 'core must not import ui or platform code' },
        ],
      }],
      'no-restricted-globals': ['error', 'window', 'document', 'localStorage'],
    },
  },
  {
    files: ['src/ui/**'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [
          { group: ['**/platform/**'], message: 'ui reaches data through repositories only' },
          { group: ['@tauri-apps/*'], message: 'ui must not call Tauri directly' },
          { group: ['**/core/db/**'], message: 'ui must not touch the SQL layer' },
        ],
      }],
    },
  },
);
