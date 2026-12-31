import { desktopDependencies } from './desktop-dependencies.mjs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ownFile = fileURLToPath(import.meta.url);
const read = (file) => readFileSync(file, 'utf8');
const digest = (text) => createHash('sha256').update(text).digest('hex');
const receipt = 'design/canvas/desktop-capture.json';

export const ADVICE = 'Run pnpm design:refresh, which captures the boards on GitHub. Forks belong on Proposals.';

export function isDesktopInput(file) {
  if (/\/(?:__tests__|test-utils|__mocks__)\/|\.(?:test|stories|spec|d)\.tsx?$/.test(file)) return false;
  if (file === 'pnpm-lock.yaml' || file === 'tsconfig.base.json') return true;
  if (/^packages\/(ui|types|client-core)\/(package|tsconfig)\.json$/.test(file)) return true;
  if (/^packages\/ui\/(index\.html$|vite\.config\.ts$|build-stubs\/)/.test(file)) return true;
  if (/^packages\/e2e\/(fixtures|helpers\/tauri)\//.test(file)) return /\.(?:[mc]?[tj]s|ndjson|json)$/.test(file);
  if (/^design\/canvas\/(capture|lib)\//.test(file)) return /\.(?:[mc]?ts|tsx|mjs|py|sh|json|css)$/.test(file);
  return (
    /^packages\/(ui\/(src|public)|client-core\/src|types\/(src|fixtures))\//.test(file) &&
    /\.(?:[mc]?tsx?|[mc]?jsx?|css|svg|woff2?|png|webp|json)$/.test(file)
  );
}

function inputHash(path) {
  if (path.endsWith('/pnpm-lock.yaml')) return digest(desktopDependencies(read(path)));
  if (!path.endsWith('/package.json')) return digest(readFileSync(path));
  const manifest = JSON.parse(read(path));
  delete manifest.version;
  return digest(JSON.stringify(manifest));
}

function inputs(root) {
  const files = execFileSync(
    'git',
    ['ls-files', '-z', '--', 'design/canvas', 'packages', 'pnpm-lock.yaml', 'tsconfig.base.json'],
    {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 8 * 1024 * 1024,
    },
  );
  const groups = new Map();
  for (const file of files.split('\0').filter(isDesktopInput).sort()) {
    const path = join(root, file);
    if (!existsSync(path)) continue;
    const group = file
      .split('/')
      .slice(0, file.startsWith('packages/ui/src/features/') ? 5 : 3)
      .join('/');
    if (!groups.has(group)) groups.set(group, createHash('sha256'));
    groups.get(group).update(file + '\0' + inputHash(path) + '\n');
  }
  return Object.fromEntries([...groups].map(([group, hash]) => [group, hash.digest('hex')]));
}

export function sourceDigest(root) {
  return digest(JSON.stringify(inputs(root)));
}

export function saveReceipt(root, captures) {
  const sources = inputs(root);
  const expected = digest(JSON.stringify(sources));
  const boards = {};
  for (const { source, exports } of captures) {
    if (source !== expected) throw Error('Inputs changed during capture');
    for (const [name, hash] of Object.entries(exports)) {
      if (Object.hasOwn(boards, name)) throw Error('Duplicate capture for ' + name);
      boards[name] = hash;
    }
  }
  const sorted = Object.fromEntries(Object.entries(boards).sort(([a], [b]) => (a < b ? -1 : 1)));
  writeFileSync(join(root, receipt), JSON.stringify({ sources, boards: sorted }, null, 2) + '\n');
}

function checkTokens(root, body) {
  const tokens = read(join(root, 'DESIGN.md')).split('---\n')[1];
  const prefix = body.slice(0, body.lastIndexOf('\n<!-- mainframe-tokens '));
  return body.endsWith('\n<!-- mainframe-tokens ' + digest(tokens + '\0' + prefix) + ' -->\n');
}

/** What a new desktop capture settles. */
export const isStale = (problem) => /desktop capture\.$|capture inputs changed\.$|has no board on the canvas\.$/.test(problem);

export function checkInstances(root) {
  const directory = join(root, 'design/canvas/project');
  const { boards } = JSON.parse(read(join(directory, 'canvas.json')));
  const { proposalBoardPrefix, proposalsPage } = JSON.parse(read(join(root, 'design/areas.json')));
  const references = JSON.parse(read(join(root, 'design/tools/reference-boards.json')));
  const path = join(root, receipt);
  const previous = existsSync(path) ? JSON.parse(read(path)) : { sources: {}, boards: {} };
  const problems = [];
  if (digest(JSON.stringify(previous.sources)) !== sourceDigest(root)) problems.push('Desktop capture inputs changed.');
  for (const [name, board] of Object.entries(boards)) {
    if (board.page === proposalsPage && name.startsWith(proposalBoardPrefix)) continue;
    const file = join(directory, name);
    if (!existsSync(file)) continue;
    const body = read(file);
    const stem = name.replace(/\.dc\.html$/, '');
    if (stem === 'Main') continue;
    if (stem === 'Foundations-Tokens') {
      if (!checkTokens(root, body))
        problems.push('Regenerate Foundations-Tokens with python3 design/canvas/foundations/build.py.');
    } else if (Object.hasOwn(references, stem)) {
      if (digest(body) !== references[stem])
        problems.push(name + ' changed. Migrate the reference to an app capture first.');
    } else if (previous.boards[stem] !== digest(stem + '\0' + body)) {
      problems.push(name + ' differs from the last desktop capture.');
    }
  }
  for (const stem of [...Object.keys(references), ...Object.keys(previous.boards)])
    if (!boards[stem + '.dc.html']) problems.push(stem + ' has no board on the canvas.');
  if (problems.some(isStale)) problems.push(ADVICE);
  return problems;
}

if (process.argv[1] === ownFile) {
  const root = resolve(ownFile, '../../..');
  if (process.argv[2] === '--save')
    saveReceipt(
      root,
      process.argv.slice(3).map((file) => JSON.parse(read(file))),
    );
  else process.stdout.write(sourceDigest(root) + '\n');
}
