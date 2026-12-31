import { availableParallelism } from 'node:os';
import { defineConfig } from 'vitest/config';
import react, { reactCompilerPreset } from '@vitejs/plugin-react';
import babel from '@rolldown/plugin-babel';
import { resolve } from 'path';

export default defineConfig({
  // Same compiler as the app build, so tests exercise the compiled output.
  plugins: [react(), babel({ presets: [reactCompilerPreset()] })],
  resolve: {
    alias: {
      '@': resolve(import.meta.dirname, './src'),
      // The source, not the build, so `vitest --changed` finds the tests a changed type affects.
      '@qlan-ro/mainframe-types': resolve(import.meta.dirname, '../types/src/index.ts'),
    },
  },
  test: {
    maxWorkers: Math.min(4, Math.max(1, availableParallelism() - 1)),
    globals: true,
    env: { NODE_ENV: 'development' },
    // A hook that loads a lazy window compiles it first, which can take over 10 seconds in CI.
    hookTimeout: 60_000,
    exclude: ['node_modules/**', 'dist/**', 'src-tauri/**'],
    pool: 'threads',
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      include: ['src/**'],
    },
    // jsdom startup dominates suite time, so only component tests (.test.tsx)
    // get it; logic tests (.test.ts) run in node. A DOM-touching .test.ts
    // opts back in with a `// @vitest-environment jsdom` pragma.
    projects: [
      {
        extends: true,
        test: {
          name: 'dom',
          setupFiles: ['src/__tests__/setup.ts'],
          environment: 'jsdom',
          include: ['src/**/*.test.tsx'],
        },
      },
      {
        extends: true,
        test: {
          name: 'node',
          setupFiles: ['src/__tests__/setup.ts'],
          environment: 'node',
          include: ['src/**/*.test.ts'],
        },
      },
    ],
  },
});
