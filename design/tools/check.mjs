#!/usr/bin/env node
// Design artifact checks. See design/README.md.
//
//   node design/tools/check.mjs                  stale desktop boards only give a warning
//   node design/tools/check.mjs --fresh-boards   they fail, as before a release
import { ADVICE, checkInstances } from './instances.mjs';
import { appendFileSync, existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const CANVAS = 'design/canvas/project';

export function loadAreas(repo = REPO) {
  return JSON.parse(readFileSync(join(repo, 'design/areas.json'), 'utf8'));
}

/** Longest prefix wins, so `features/chat/composer/` beats `features/chat/`. */
function longest(candidates, value, keyOf) {
  let best = null;
  let bestLen = -1;
  for (const c of candidates) {
    for (const p of keyOf(c)) {
      if (value.startsWith(p) && p.length > bestLen) {
        best = c;
        bestLen = p.length;
      }
    }
  }
  return best;
}

export function areaForPath(cfg, file) {
  if (cfg.ignore.some((s) => file.includes(s))) return null;
  if (cfg.visual && !cfg.visual.some((ext) => file.endsWith(ext)) && !cfg.visualDependencies?.includes(file)) {
    return null;
  }
  return longest(cfg.areas, file, (a) => a.paths);
}

export function areaForBoard(cfg, board) {
  if (board.startsWith(cfg.proposalBoardPrefix)) return { id: 'proposals', page: cfg.proposalsPage, boards: [] };
  return longest(cfg.areas, board, (a) => a.boards);
}

/** Canvas index and files agree, and every board sits on its area's page. Returns a list of problems. */
export function checkCanvas(cfg, repo = REPO) {
  const problems = [];
  const dir = join(repo, CANVAS);
  const index = JSON.parse(readFileSync(join(dir, 'canvas.json'), 'utf8'));
  const files = new Set(readdirSync(dir).filter((f) => f.endsWith('.dc.html')));
  const boards = new Set(Object.keys(index.boards));
  const pages = new Set((index.pages || []).map((p) => p.id));

  for (const f of files) if (!boards.has(f)) problems.push(`${f} is in ${CANVAS} but not in canvas.json`);
  for (const b of boards) if (!files.has(b)) problems.push(`canvas.json lists ${b}, which has no file`);
  const order = new Set(index.order || []);
  if (order.size !== boards.size || [...boards].some((b) => !order.has(b))) {
    problems.push('canvas.json `order` must list every board exactly once');
  }

  const wanted = new Set([...cfg.areas.map((a) => a.page), cfg.proposalsPage]);
  for (const p of wanted) if (!pages.has(p)) problems.push(`page "${p}" (design/areas.json) is missing from canvas.json`);
  for (const p of pages) if (!wanted.has(p)) problems.push(`canvas page "${p}" belongs to no area in design/areas.json`);

  for (const [name, b] of Object.entries(index.boards)) {
    const stem = name.replace(/\.dc\.html$/, '');
    const area = areaForBoard(cfg, stem);
    if (!area) {
      problems.push(`${name} matches no area's board prefixes (design/areas.json)`);
      continue;
    }
    const page = b.page || (index.pages && index.pages[0] && index.pages[0].id);
    if (page !== area.page) problems.push(`${name} is on page "${page}" but belongs on "${area.page}"`);
  }
  for (const [id, n] of Object.entries(index.notes || {})) {
    if (n.page && !pages.has(n.page)) problems.push(`note "${id}" is on unknown page "${n.page}"`);
  }
  for (const a of cfg.areas) {
    if (a.brief && !existsSync(join(repo, a.brief))) problems.push(`area "${a.id}" names brief ${a.brief}, which does not exist`);
  }
  return problems;
}

const LOCAL = JSON.parse(readFileSync(join(REPO, 'design/canvas/lib/local-paths.json'), 'utf8'));
const ENCODED = new RegExp(LOCAL.encoded, 'g');
const BASE64 = new RegExp(LOCAL.base64, 'g');
const WRAP = new RegExp(LOCAL.wrap, 'g');
const ENCODED_SLASH = new RegExp(LOCAL.encodedSlash, 'g');
const BREAKS = new RegExp(LOCAL.breaks, 'g');
const LOCAL_PATH = new RegExp(
  `(?:${LOCAL.exempt.join('|')})|((?:${[LOCAL.paths, ...LOCAL.more].join('|')})${LOCAL.end})`,
  'g',
);

const decoded = (_, byHex, entityHex, entity, octal, slash) => {
  if (byHex || entityHex) return String.fromCharCode(parseInt(byHex || entityHex, 16));
  if (entity || octal) return String.fromCharCode(entity ? Number(entity) : parseInt(octal, 8));
  return slash ? '/' : '\\';
};

/** What a base64 run says. Dropping the NULs reads UTF-16 as well. */
const unbase64 = (run) => Buffer.from(run, 'base64').toString('latin1').replaceAll('\0', '');

/** Home and temp paths of a machine in `text`, escaped and base64 ones included. `lib/boards.py` holds new boards to the same rule. */
export function localPaths(text) {
  const runs = new Set([text, text.replace(WRAP, '')].flatMap((t) => t.match(BASE64) ?? []));
  const texts = [text, ...[...runs].map(unbase64)].flatMap((t) => [
    t.replace(ENCODED_SLASH, '/'),
    t.replace(ENCODED, decoded).replace(BREAKS, '\n'),
  ]);
  const found = texts.flatMap((t) => [...t.matchAll(LOCAL_PATH)].map(([, path]) => path).filter(Boolean));
  return [...new Set(found)].sort();
}

/** What is published or describes it: boards, index, design system, spec, prototype, briefs and the two guides. */
const PUBLISHED = [CANVAS, 'design/redesign', 'packages/ui/.impeccable', 'DESIGN.md', 'design/README.md'];

const filesIn = (path) =>
  statSync(path).isFile()
    ? [path]
    : readdirSync(path, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => join(entry.parentPath, entry.name));

/** The published design files name no machine's paths. */
export function checkLocalPaths(repo = REPO) {
  const problems = [];
  for (const file of PUBLISHED.flatMap((path) => filesIn(join(repo, path)))) {
    if (!/\.(?:html|json|css|js|md|svg)$/.test(file)) continue;
    const found = localPaths(readFileSync(file, 'utf8'));
    if (found.length) problems.push(`${relative(repo, file)} holds local paths: ${found.slice(0, 5).join(', ')}`);
  }
  return problems;
}

function summary(lines) {
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n`);
}

function main() {
  const { stale, problems: broken } = checkInstances(REPO);
  const problems = [...checkCanvas(loadAreas()), ...checkLocalPaths(), ...broken];
  const mustBeFresh = process.argv.includes('--fresh-boards');
  if (stale.length && mustBeFresh) problems.push(...stale, ADVICE);
  else if (stale.length) {
    const headline = 'Boards need a refresh before the release';
    console.warn([headline, ...stale.map((line) => `  - ${line}`), ADVICE].join('\n'));
    if (process.env.GITHUB_ACTIONS) process.stdout.write(`::warning::${headline}. ${ADVICE}\n`);
    summary([`### ${headline}`, ...stale.map((line) => `- ${line}`), '', ADVICE]);
  }
  if (problems.length) {
    console.error(`Design canvas: ${problems.length} problem(s)`);
    for (const p of problems) console.error(`  - ${p}`);
    summary(['### Design canvas', ...problems.map((p) => `- ${p}`)]);
    process.exit(1);
  }
  const fresh = stale.length ? '' : ', the boards are fresh';
  process.stdout.write(`Design canvas: index, files and pages agree${fresh}, and no local paths were found.\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
