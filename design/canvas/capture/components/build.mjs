import { resolve } from 'node:path';
import { build } from '../../../../packages/ui/node_modules/vite/dist/node/index.js';

const root = resolve(import.meta.dirname, '../../../../packages/ui');
await build({
  root,
  publicDir: false,
  resolve: { dedupe: ['react', 'react-dom', '@assistant-ui/react'] },
  build: {
    outDir: resolve(import.meta.dirname, '../.work/examples'),
    emptyOutDir: true,
    rolldownOptions: {
      input: resolve(import.meta.dirname, 'examples.tsx'),
      output: { entryFileNames: 'examples.js', codeSplitting: false },
    },
  },
});
