import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: import.meta.dirname,
  test: { name: 'client-core', globals: true, isolate: false, include: ['tests/**/*.test.ts'] },
});
