// @ts-check
import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/node_modules/**',
      '**/coverage/**',
      '.data/**',
      'apps/web/e2e/.results/**',
      'apps/web/e2e/.report/**',
      'docs/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' },
      ],
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
      'no-console': ['warn', { allow: ['warn', 'error', 'table'] }],
      eqeqeq: ['error', 'smart'],
    },
  },
  {
    files: [
      'apps/api/**/*.ts',
      'packages/shared/**/*.ts',
      'scripts/**/*.mjs',
      '**/*.config.{js,ts}',
    ],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['apps/web/src/**/*.{ts,tsx}'],
    languageOptions: { globals: globals.browser },
    plugins: { 'react-hooks': reactHooks, 'react-refresh': reactRefresh },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
    },
  },
  {
    // shadcn/ui primitives export variants; the router and auth context are modules, not HMR boundaries.
    files: [
      'apps/web/src/components/ui/**',
      'apps/web/src/app/router.tsx',
      'apps/web/src/auth/AuthProvider.tsx',
      'apps/web/src/test/**',
    ],
    rules: { 'react-refresh/only-export-components': 'off' },
  },
  {
    files: [
      '**/*.test.{ts,tsx}',
      '**/test/**',
      'apps/web/e2e/**',
      'apps/api/bench/**',
      'apps/api/src/seed/run.ts',
      'scripts/**',
    ],
    rules: { 'no-console': 'off' },
  },
);
