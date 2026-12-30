// Unminified UI with React's profiling renderer, for naming causes only. Run from <worktree>/packages/ui: node build_profile.mjs <outDir>
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
const ui = process.cwd();
const { build } = await import(pathToFileURL(path.join(ui, 'node_modules/vite/dist/node/index.js')).href);
await build({
  root: ui,
  configFile: path.join(ui, 'vite.config.ts'),
  logLevel: 'warn',
  build: { minify: false, outDir: process.argv[2], emptyOutDir: true },
  plugins: [
    {
      name: 'react-profiling',
      enforce: 'pre',
      resolveId(id, from) {
        if (id === 'react-dom/client') return this.resolve('react-dom/profiling', from, { skipSelf: true });
      },
    },
  ],
});
