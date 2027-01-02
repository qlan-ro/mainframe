import { defineConfig } from 'vitest/config';

/** These start Electron, so they need a Mac and its binary. */
export default defineConfig({
  test: { include: ['tests/app/**/*.test.ts'], testTimeout: 30_000, hookTimeout: 60_000, maxWorkers: 2 },
});
