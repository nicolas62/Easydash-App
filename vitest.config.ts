import { defineConfig } from 'vitest/config';

// Run through `npm test` (scripts/vitest.mjs), which normalizes the Windows drive letter.
export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify('test'),
  },
  test: {
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    environment: 'node',
    testTimeout: 20_000,
  },
});
