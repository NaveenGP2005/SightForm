import tseslint from 'typescript-eslint';

const network = ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource'];

export default tseslint.config(
  { ignores: ['dist', 'public', 'node_modules'] },
  ...tseslint.configs.recommended,
  { rules: { '@typescript-eslint/no-unused-vars': ['error', { varsIgnorePattern: '^_', argsIgnorePattern: '^_' }] } },
  {
    // Only src/api may talk to the network (CLAUDE.md §3).
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/api/**', 'src/seal/**'],
    rules: {
      'no-restricted-globals': ['error', ...network],
      'no-restricted-properties': [
        'error',
        { object: 'navigator', property: 'sendBeacon' },
        ...['window', 'self', 'globalThis'].flatMap((object) => network.map((property) => ({ object, property }))),
      ],
    },
  },
  {
    // Answers must never reach a log.
    files: ['src/vault/**', 'src/interview/**', 'src/stt/**'],
    rules: { 'no-console': 'error' },
  },
  {
    files: ['src/policy/**', 'src/vault/**', 'src/api/**'],
    rules: { '@typescript-eslint/no-explicit-any': 'error' },
  },
);
