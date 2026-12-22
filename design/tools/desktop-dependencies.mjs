import { parseAllDocuments } from 'yaml';

const roots = ['packages/ui', 'packages/types', 'packages/client-core', 'packages/e2e'];

function dependencies(entry) {
  return ['dependencies', 'devDependencies', 'optionalDependencies'].flatMap((key) =>
    Object.entries(entry[key] ?? {}).map(([name, value]) => [name, value.version ?? value]),
  );
}

function workspaceLock(text) {
  for (const document of parseAllDocuments(text, { strict: false })) {
    if (document.errors.length) throw document.errors[0];
    const lock = document.toJS();
    if (lock?.importers?.['packages/ui']) return lock;
  }
  throw Error('Missing desktop workspace in pnpm-lock.yaml');
}

export function desktopDependencies(text) {
  const { importers, snapshots, packages } = workspaceLock(text);
  const projects = roots.filter((root) => importers[root]).map((root) => [root, importers[root]]);
  const queue = projects.flatMap(([, importer]) => dependencies(importer));
  const reached = new Map();
  for (const [name, version] of queue) {
    if (version.startsWith('link:')) continue;
    const direct = name + '@' + version;
    const key = Object.hasOwn(snapshots, direct) ? direct : version;
    if (reached.has(key)) continue;
    const metadata = packages[key.split('(')[0]];
    const snapshot = snapshots[key];
    if (!metadata || !snapshot) throw Error('Unresolved desktop dependency ' + direct);
    reached.set(key, [metadata, snapshot]);
    queue.push(...dependencies(snapshot));
  }
  return JSON.stringify([projects, [...reached.keys()].sort().map((key) => [key, ...reached.get(key)])]);
}
