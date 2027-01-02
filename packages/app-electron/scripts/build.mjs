/** Bundles the main process and the preload into out/. Every build is a local one until the release pipeline exists. */
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'rolldown';

const root = join(import.meta.dirname, '..');
rmSync(join(root, 'out'), { recursive: true, force: true });

const define = {
  __RELEASE__: 'false',
  __WORKER_DOMAIN__: JSON.stringify(process.env.VITE_MAINFRAME_WORKER_DOMAIN ?? ''),
};
// CommonJS: Electron may be ready before an ES module has run, and the keychain switch must come first.
const bundle = (input, file) =>
  build({
    input: join(root, input),
    platform: 'node',
    external: ['electron', /^node:/],
    transform: { define: { ...define, 'import.meta.dirname': '__dirname' } },
    output: { file: join(root, 'out', file), format: 'cjs', codeSplitting: false },
  });

await Promise.all([bundle('src/main/index.ts', 'main.cjs'), bundle('src/preload/index.ts', 'preload.cjs')]);
