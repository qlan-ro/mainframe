import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ownFile = fileURLToPath(import.meta.url);
const read = (file) => readFileSync(file, 'utf8');
const digest = (text) => createHash('sha256').update(text).digest('hex');

export function isDesktopInput(file) {
  return (
    /^packages\/ui\/(src|public)\//.test(file) &&
    !/\/(?:__tests__|test-utils|__mocks__)\/|\.(?:test|stories|spec|d)\.tsx?$/.test(file) &&
    /\.(?:tsx?|jsx?|css|svg|woff2?|png|webp|json)$/.test(file)
  );
}

export function sourceDigest(root) {
  const hash = createHash('sha256');
  for (const dir of ['packages/ui/src', 'packages/ui/public']) {
    const path = join(root, dir);
    if (!existsSync(path)) continue;
    const files = readdirSync(path, { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile())
      .map((f) => join(f.parentPath, f.name).slice(root.length + 1))
      .sort();
    for (const file of files) {
      if (!isDesktopInput(file)) continue;
      hash.update(file + '\0' + digest(readFileSync(join(root, file))) + '\n');
    }
  }
  return hash.digest('hex');
}

export function checkInstances(root) {
  const directory = join(root, 'design/canvas/project');
  const { boards } = JSON.parse(read(join(directory, 'canvas.json')));
  const file = join(root, 'design/tools/reference-boards.json');
  const references = existsSync(file) ? JSON.parse(read(file)) : {};
  const source = sourceDigest(root);
  const problems = [];
  for (const [name, board] of Object.entries(boards)) {
    if (board.page === 'proposals' && name.startsWith('Proposal-')) continue;
    const path = join(directory, name);
    if (!existsSync(path)) continue;
    const body = read(path);
    const stem = name.replace(/\.dc\.html$/, '');
    if (stem === 'Main') continue;
    if (stem === 'Foundations-Tokens') {
      const tokens = read(join(root, 'DESIGN.md')).split('---\n')[1];
      if (
        !body.endsWith(
          '\n<!-- mainframe-tokens ' +
            digest(tokens + '\0' + body.slice(0, body.lastIndexOf('\n<!-- mainframe-tokens '))) +
            ' -->\n',
        )
      )
        problems.push('Regenerate Foundations-Tokens from DESIGN.md.');
      continue;
    }
    if (
      Object.hasOwn(references, stem) &&
      ['Shell-SidebarMobile', 'Chat-ComposerMobile', 'Chat-TranscriptEmbed'].includes(stem)
    ) {
      if (digest(body) !== references[stem])
        problems.push(name + ' changed. Migrate the reference to an app capture first.');
      continue;
    }
    const stamp = body.match(/\n<!-- mainframe-instance ([a-f0-9]{64}) ([a-f0-9]{64}) -->\n$/);
    if (!stamp || stamp[1] !== source) problems.push(name + ' needs a current app capture.');
    else if (stamp[2] !== digest(stem + '\0' + source + '\0' + body.slice(0, stamp.index)))
      problems.push(name + ' was edited outside capture.');
  }
  for (const stem of Object.keys(references))
    if (!boards[stem + '.dc.html']) problems.push(stem + ' still listed in reference-boards.json');
  if (problems.length)
    problems.push('Run bash design/canvas/capture/run.sh all. Independent designs belong on Proposals.');
  return problems;
}

if (process.argv[1] === ownFile) process.stdout.write(sourceDigest(resolve(ownFile, '../../..')) + '\n');
