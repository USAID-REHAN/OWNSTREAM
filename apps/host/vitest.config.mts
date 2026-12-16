import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      // The shared contract is read from its source, so the tests do not need a build first.
      '@ownstream/shared': fileURLToPath(new URL('../../packages/shared/src/index.ts', import.meta.url)),
      '@ownstream/look': fileURLToPath(new URL('../../packages/look/src/index.ts', import.meta.url)),
    },
  },
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
    // Only a limit for a test that hangs. The disk of a CI machine can stall for seconds.
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
