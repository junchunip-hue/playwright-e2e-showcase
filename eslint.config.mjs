import playwright from 'eslint-plugin-playwright';
import simpleImportSort from 'eslint-plugin-simple-import-sort';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      'node_modules/',
      'playwright-report/',
      'test-results/',
      'blob-report/',
      'playwright/.auth/',
      'toolshop/',
      'tests/features/',
    ],
  },
  ...tseslint.configs.recommended,
  // Import order (docs/coding-rules.md): packages first, then relative imports, each group sorted. `npm run format` fixes it.
  {
    plugins: { 'simple-import-sort': simpleImportSort },
    rules: { 'simple-import-sort/imports': 'error', 'simple-import-sort/exports': 'error' },
  },
  // An unawaited promise in a step, page or fixture lets a test go on before the action happened: a flake that passes
  // review. Type-aware, so it needs the TypeScript project (tsconfig.json).
  {
    files: ['src/**/*.ts', 'tests/**/*.ts', 'playwright.config.ts'],
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    rules: {
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': 'error',
      '@typescript-eslint/await-thenable': 'error',
    },
  },
  // Playwright's rules on every file that drives Playwright: the steps, pages, modules and fixtures in src/ as well as
  // the hand-written tests.
  {
    ...playwright.configs['flat/recommended'],
    files: ['src/**/*.ts', 'tests/**/*.ts'],
    // playwright-bdd's Given/When/Then are test bodies: an expect inside a step runs inside a test.
    settings: { playwright: { globalAliases: { test: ['Given', 'When', 'Then'] } } },
    rules: {
      ...playwright.configs['flat/recommended'].rules,
      // Environment gates such as test.skip(isPublicDemo, ...) are allowed; unconditional skips are not.
      'playwright/no-skipped-test': ['warn', { allowConditional: true }],
    },
  },
  // A step is one sentence, not a whole test: a Given or When asserts nothing by design, a step defined by a regex has
  // no string title, and a guard that names the missing earlier step (`if (!ctx.x) throw ...`) is not test logic.
  {
    files: ['src/steps/**/*.ts'],
    rules: {
      'playwright/expect-expect': 'off',
      'playwright/valid-title': 'off',
      'playwright/no-conditional-in-test': 'off',
    },
  },
);
