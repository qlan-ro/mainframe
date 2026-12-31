import { availableParallelism } from 'node:os';
import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: import.meta.dirname,
  resolve: {
    // The source, not the build, so `vitest --changed` finds the tests a changed type affects.
    alias: { '@qlan-ro/mainframe-types': resolve(import.meta.dirname, '../types/src/index.ts') },
  },
  test: {
    maxWorkers: Math.min(4, Math.max(1, availableParallelism() - 1)),
    name: 'client-core',
    globals: true,
    include: ['tests/**/*.test.ts'],
  },
});
