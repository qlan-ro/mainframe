import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

const plane = 'packages/ui/src/features/chat/controller/acp-session-plane.ts';
const base = process.env.BENCH_BASE;
if (!base || !/^[0-9a-f]{7,40}$/.test(base)) throw new Error('Set BENCH_BASE to the baseline commit SHA');

export default defineConfig({
  resolve: { alias: { '@': resolve('packages/ui/src') } },
  plugins: [
    {
      name: 'baseline-session-plane',
      enforce: 'pre',
      load(id) {
        if (id === resolve(plane) + '?baseline')
          return execFileSync('git', ['show', base + ':' + plane], { encoding: 'utf8' });
      },
    },
  ],
  test: {
    include: ['docs/benchmarks/harness/ui/history-retention.test.ts'],
    setupFiles: ['packages/ui/src/__tests__/setup.ts'],
    pool: 'forks',
    execArgv: ['--expose-gc'],
    maxWorkers: 1,
    testTimeout: 120_000,
  },
});
