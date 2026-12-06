import { defineConfig } from 'vitest/config';
import react, { reactCompilerPreset } from '@vitejs/plugin-react';
import babel from '@rolldown/plugin-babel';
import { globSync, readFileSync } from 'node:fs';
import { resolve } from 'path';

const logicTests = 'src/**/*.test.ts';
const excludes = ['node_modules/**', 'dist/**', 'src-tauri/**'];
const jsdomLogicTests = globSync(logicTests, { cwd: import.meta.dirname }).filter((file) => {
  const source = readFileSync(resolve(import.meta.dirname, file), 'utf8');
  return source.match(/@(?:vitest|jest)-environment\s+([\w-]+)\b/)?.[1] === 'jsdom';
});

export default defineConfig({
  // Same compiler as the app build, so tests exercise the compiled output.
  plugins: [react(), babel({ presets: [reactCompilerPreset()] })],
  resolve: {
    alias: {
      '@': resolve(import.meta.dirname, './src'),
    },
  },
  test: {
    globals: true,
    env: { NODE_ENV: 'development' },
    exclude: excludes,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      include: ['src/**'],
    },
    // jsdom startup dominates suite time, so only component tests (.test.tsx)
    // get it; logic tests (.test.ts) run in node. A DOM-touching .test.ts
    // opts into the isolated DOM project with a `// @vitest-environment jsdom` pragma.
    projects: [
      {
        extends: true,
        test: {
          name: 'dom',
          setupFiles: ['src/__tests__/setup.ts'],
          environment: 'jsdom',
          include: ['src/**/*.test.tsx', ...jsdomLogicTests],
        },
      },
      '../client-core/vitest.config.ts',
      {
        extends: true,
        test: {
          name: 'node',
          setupFiles: ['src/__tests__/setup.ts'],
          environment: 'node',
          isolate: false,
          include: [logicTests],
          exclude: [...excludes, ...jsdomLogicTests],
        },
      },
    ],
  },
});
