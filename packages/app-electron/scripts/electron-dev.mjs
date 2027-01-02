/**
 * Starts the Electron window on a daemon you started yourself:
 * `DAEMON_PORT=31500 pnpm --filter @qlan-ro/mainframe-app-electron electron:dev`. Build packages/ui first.
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import electron from 'electron';

const root = join(import.meta.dirname, '..');
if (!existsSync(join(root, '../ui/dist/index.html'))) {
  console.error('Build the interface first: pnpm --filter @qlan-ro/mainframe-ui build');
  process.exit(1);
}
await import('./build.mjs');

const child = spawn(electron, [root], {
  stdio: 'inherit',
  env: {
    MAINFRAME_EXTERNAL_DAEMON: '1',
    MAINFRAME_ELECTRON_PROFILE: join(root, '.profile'),
    ...process.env,
  },
});
child.on('close', (code) => process.exit(code ?? 1));
