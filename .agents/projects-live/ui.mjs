/** One person's desktop UI: the app's own Vite config with a cache of its own, so two can run side by side. */
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { REPO, RUN } from './setup.mjs';

const root = path.join(REPO, 'packages/ui');
const vite = createRequire(path.join(root, 'package.json')).resolve('vite');
const { createServer } = await import(pathToFileURL(vite));
process.chdir(root);
// Under `node_modules`, or the React Compiler plugin takes the pre-bundled dependencies for app code and never finishes.
const cacheDir = path.join(RUN, 'node_modules/.vite', process.argv[2]);
/** The desktop app keeps paired workers and the Cloud session in the keychain; here `browser.mjs` keeps them, so a reload is a restart. */
const keptHost = {
  name: 'kept-host',
  enforce: 'pre',
  transform(code, id) {
    if (!id.endsWith('/lib/host/fake-adapter.ts')) return undefined;
    const kept = code.replace(/(_(?:daemonsMeta|daemonsTokens|cloudSessions)) = new Map</g, '$1 = new KeptMap<');
    if (kept.split('new KeptMap<').length !== 4)
      throw new Error('The browser host no longer keeps its state in three maps.');
    return kept.replace(/new KeptMap<([^>]*)>\(\)/g, (_, types) => `(globalThis as any).keptMap() as Map<${types}>`);
  },
};
const server = await createServer({ root, cacheDir, plugins: [keptHost] });
await server.listen();
