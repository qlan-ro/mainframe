import { availableParallelism } from 'node:os';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: import.meta.dirname,
  test: {
    maxWorkers: Math.min(4, Math.max(1, availableParallelism() - 1)),
    name: 'client-core',
    globals: true,
    include: ['tests/**/*.test.ts'],
  },
});
