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
const server = await createServer({ root, cacheDir });
await server.listen();
