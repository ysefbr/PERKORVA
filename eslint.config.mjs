// Lint guardrails required by the plan (§3.3 dependency rules, §3.6 "no category conditionals").
import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

// Seeded category codes (§1.3). Core code must never branch on them (§3.6, D-16).
const CATEGORY_CODES =
  'barbershop|hair_beauty_salon|nail_studio|spa_wellness|massage_center|car_wash_detailing|fitness_studio';
const categoryLiteral = `Literal[value=/^(${CATEGORY_CODES})$/]`;

const coreRestrictions = [
  {
    selector: `BinaryExpression[operator=/^(===|!==|==|!=)$/] > ${categoryLiteral}`,
    message: 'Category-code conditionals are forbidden in core code (plan §3.6). Use category data or capabilities.',
  },
  {
    selector: `SwitchCase > ${categoryLiteral}`,
    message: 'Category-code conditionals are forbidden in core code (plan §3.6). Use category data or capabilities.',
  },
  {
    selector: "CallExpression[callee.object.name='sql'][callee.property.name='raw']",
    message: 'sql.raw is allowed only in the migrator (plan §3.3 rule 4). Use parameterized sql`` templates.',
  },
  {
    // Only the FIRST quasi: `update ${t} set x = 1` is an UPDATE, not a session SET.
    selector: 'TemplateLiteral > TemplateElement:first-child[value.raw=/^\\s*set\\s+(?!local\\b)[a-z_.]+\\s*(=|to)\\s/i]',
    message: 'Session-level SET is banned (plan §5.3). Use set_config(..., true) inside withTenantTx.',
  },
  {
    selector: 'Literal[value=/^\\s*set\\s+(?!local\\b)[a-z_.]+\\s*(=|to)\\s/i]',
    message: 'Session-level SET is banned (plan §5.3). Use set_config(..., true) inside withTenantTx.',
  },
];

export default tseslint.config(
  { ignores: ['**/dist/**', '**/node_modules/**', '**/coverage/**', '*.md', '.data/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'no-restricted-syntax': ['error', ...coreRestrictions],
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['../*/*.repository', '../*/*.repository.js', '**/modules/*/*.repository', '**/modules/*/*.repository.js'],
              message: "Import another module's service from its index.ts, never its repository (plan §3.3 rule 1).",
            },
            {
              group: ['**/core/db/platform-tx', '**/core/db/platform-tx.js'],
              message: 'withPlatformTx is only for modules/platform (plan §3.3 rule 3).',
            },
          ],
        },
      ],
    },
  },
  {
    // The migrator is the single place allowed to execute raw SQL files.
    files: ['apps/api/src/migrate/**'],
    rules: { 'no-restricted-syntax': ['error', ...coreRestrictions.filter((r) => !r.selector.includes("'raw'"))] },
  },
  {
    // Category data management and seeds may name category codes; tests assert on seeded data (ADR 0005).
    files: [
      'apps/api/src/modules/categories/**',
      'apps/admin/src/features/categories/**',
      'db/seeds/**',
      '**/test/**',
      '**/*.test.ts',
      '**/*.test.tsx',
    ],
    rules: { 'no-restricted-syntax': ['error', ...coreRestrictions.slice(2)] },
  },
  {
    // The platform module is the only place allowed to use the BYPASSRLS transaction helper.
    files: ['apps/api/src/modules/platform/**'],
    rules: { 'no-restricted-imports': 'off' },
  },
);
