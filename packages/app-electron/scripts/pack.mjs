/**
 * Packs the built shell and interface into an app for this Mac only: no Developer ID, and a local build like every
 * other one, so it uses the mock keychain. `node scripts/pack.mjs <folder>` prints the path of the app.
 */
import { createPackage, getRawHeader } from '@electron/asar';
import { flipFuses } from '@electron/fuses';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { FUSES } from './fuses.mjs';

const root = join(import.meta.dirname, '..');
const ui = join(root, '../ui/dist');
const bundle = join(realpathSync(join(root, 'node_modules/electron')), 'dist/Electron.app');
for (const needed of [join(root, 'out/main.cjs'), join(ui, 'index.html'), bundle])
  if (!existsSync(needed)) throw new Error(`Build first: ${needed} is missing`);

const run = (program, ...args) => execFileSync(program, args, { stdio: ['ignore', 'ignore', 'inherit'] });

const target = resolve(process.argv[2] ?? join(root, 'dist'));
const app = join(target, 'Mainframe Local.app');
mkdirSync(target, { recursive: true });
rmSync(app, { recursive: true, force: true });
run('cp', '-Rc', bundle, app);

const resources = join(app, 'Contents/Resources');
rmSync(join(resources, 'default_app.asar'), { force: true });
const archive = join(resources, 'app.asar');
const inside = mkdtempSync(join(tmpdir(), 'mf-electron-pack-'));
try {
  cpSync(join(root, 'out'), join(inside, 'out'), { recursive: true });
  cpSync(ui, join(inside, 'ui'), { recursive: true });
  writeFileSync(
    join(inside, 'package.json'),
    JSON.stringify({ name: 'mainframe', version: '0.0.0', main: 'out/main.cjs' }),
  );
  await createPackage(inside, archive);
} finally {
  rmSync(inside, { recursive: true });
}

const hash = createHash('sha256').update(getRawHeader(archive).headerString).digest('hex');
const plist = join(app, 'Contents/Info.plist');
const integrity = JSON.stringify({ 'Resources/app.asar': { algorithm: 'SHA256', hash } });
run('plutil', '-replace', 'ElectronAsarIntegrity', '-json', integrity, plist);
// Not Mainframe's own id, and no `mainframe:` links, which macOS would take away from the installed app.
run('plutil', '-replace', 'CFBundleIdentifier', '-string', 'ro.qlan.mainframe.electron-local', plist);
run('plutil', '-replace', 'LSMinimumSystemVersion', '-string', '13.0', plist);

await flipFuses(app, FUSES);
run('codesign', '--force', '--deep', '--sign', '-', app);
run('codesign', '--verify', '--deep', app);
console.log(app);
