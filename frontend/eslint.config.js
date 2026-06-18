import js from '@eslint/js';
import prettierConfig from 'eslint-config-prettier';
import globals from 'globals';

export default [
  // Global ignores — never lint these
  {
    ignores: [
      'node_modules/**',
      'dist/**',
      '../rust/pkg/**',
      'public/**',
      '**/*.min.js',
      '**/*.bundle.js',
    ],
  },

  // Base recommended rules (catches real errors, not style)
  js.configs.recommended,

  // Main config for all project JS
  {
    files: ['**/*.js', '**/*.mjs', '**/*.cjs'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: {
        // Browser APIs
        ...globals.browser,
        // Node APIs (vite config, tools, test-setup)
        ...globals.node,
      },
    },
    rules: {
      // Errors that indicate real bugs
      'no-debugger': 'error',
      'no-undef': 'error',

      // Unused vars: warn (not error) — existing codebase has many
      'no-unused-vars': [
        'warn',
        {
          vars: 'all',
          args: 'after-used',
          ignoreRestSiblings: true,
          // Underscored prefixes are conventional "intentionally unused"
          varsIgnorePattern: '^_',
          argsIgnorePattern: '^_',
          // catch (_) { ... } is a common idiom for intentionally discarded errors
          caughtErrors: 'none',
        },
      ],

      // These are off to avoid flooding noise on the existing codebase
      'no-console': 'off',
      'no-constant-condition': ['warn', { checkLoops: false }],

      // Turned off: stylistic rules are delegated entirely to Prettier
      'indent': 'off',
      'quotes': 'off',
      'semi': 'off',
    },
  },

  // Test files — add vitest globals so `describe`, `it`, `expect` are not no-undef
  {
    files: ['src/**/*.test.js', 'src/test-setup.js'],
    languageOptions: {
      globals: {
        ...globals.vitest,
      },
    },
    rules: {
      // Tests commonly use no-unused expressions (expect.assertions etc.) —
      // no need to warn on those patterns
      'no-unused-vars': 'warn',
    },
  },

  // Turn off all ESLint rules that conflict with Prettier formatting
  // (must be last so it overrides the rules above)
  prettierConfig,
];
