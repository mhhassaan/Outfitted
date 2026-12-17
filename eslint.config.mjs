// Minimal ESLint setup (flat config): the recommended TypeScript rules, Prettier owns formatting.
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';
import globals from 'globals';

export default tseslint.config(
  { ignores: ['**/dist/**', '**/node_modules/**', '**/.next/**', '**/coverage/**', '**/next-env.d.ts', 'apps/api/prisma/migrations/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  prettier,
  {
    languageOptions: { globals: { ...globals.node } },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' }],
      // The Prisma and Express boundaries need a few explicit anys; keep them visible as warnings, not failures.
      '@typescript-eslint/no-explicit-any': 'warn',
      // NUL and control characters are matched on purpose (audit text cleaning, return-to validation, ANSI stripping in tests).
      'no-control-regex': 'off',
      'no-useless-assignment': 'warn',
    },
  },
  { files: ['apps/web/**/*.{ts,tsx}'], languageOptions: { globals: { ...globals.browser, ...globals.node } } },
  { files: ['**/*.{spec,e2e-spec}.ts', 'apps/api/test/**'], rules: { '@typescript-eslint/no-explicit-any': 'off' } },
);
