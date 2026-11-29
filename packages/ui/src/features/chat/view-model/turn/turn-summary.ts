/** "read 2 files, searched 1 pattern": what a turn's steps did, in the order of weight. Pure. */
import { normalizedPath } from './file-summary';
import { EXPLORE_KINDS, toolKind, type ToolKind } from './tool-kind';
import { argText, commandSummary, mcpName } from './tool-values';
import type { ToolPart } from './types';
import { displayText, record } from './values';

const MAX_PARTS = 3;

type Category = 'edit' | 'read' | 'grep' | 'list' | 'shell' | 'fetch' | 'web' | 'image' | 'artifact' | 'tool';
const ORDER: readonly Category[] = [
  'edit',
  'read',
  'grep',
  'list',
  'shell',
  'fetch',
  'web',
  'image',
  'artifact',
  'tool',
];
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const phrases: Record<Category, (n: number) => string> = {
  edit: (n) => `edited ${plural(n, 'file')}`,
  read: (n) => `read ${plural(n, 'file')}`,
  grep: (n) => `searched ${plural(n, 'pattern')}`,
  list: (n) => `listed ${plural(n, 'folder')}`,
  shell: (n) => `ran ${plural(n, 'command')}`,
  fetch: (n) => `fetched ${plural(n, 'page')}`,
  web: (n) => `searched the web${n === 1 ? '' : ` ${plural(n, 'time')}`}`,
  image: (n) => `generated ${plural(n, 'image')}`,
  artifact: (n) => `published ${plural(n, 'artifact')}`,
  tool: (n) => `called ${plural(n, 'tool')}`,
};

/** The category a call counts under, and the one target it counts once for. */
function classify(part: ToolPart): { key: Category | `mcp:${string}`; target?: string } | undefined {
  const args = record(part.args) ?? {};
  const kind = toolKind(part.toolName);
  switch (kind) {
    case 'subagent':
    case 'delegate':
    case 'workflow':
      return undefined; // the header counts child work itself (T1e)
    case 'edit':
    case 'write':
      return { key: 'edit', target: normalizedPath(args.file_path) || undefined };
    case 'read':
      return { key: 'read', target: normalizedPath(args.file_path) || undefined };
    case 'grep':
    case 'glob':
      return { key: 'grep', target: displayText(args.pattern ?? args.glob) || undefined };
    case 'list':
      return { key: kind };
    case 'shell': {
      const summary = commandSummary(part);
      return summary ? { key: summary.kind, target: summary.target } : { key: 'shell' };
    }
    case 'web-search':
      return { key: 'web' };
    case 'mcp':
      return { key: `mcp:${mcpName(part.toolName).server}` };
    case 'fetch':
    case 'artifact':
      return { key: kind };
    default:
      return { key: 'tool' };
  }
}

/** `images`: pictures the agent made, which no tool call stands for. */
export function turnSummary(parts: readonly ToolPart[], images = 0): string {
  const tallies = new Map<string, { targets: Set<string>; anonymous: number }>();
  for (const part of parts) {
    const entry = classify(part);
    if (!entry) continue;
    const tally = tallies.get(entry.key) ?? { targets: new Set<string>(), anonymous: 0 };
    if (entry.target) tally.targets.add(entry.target);
    else tally.anonymous++;
    tallies.set(entry.key, tally);
  }
  if (images) tallies.set('image', { targets: new Set(), anonymous: images });
  const servers = [...tallies.keys()].filter((key) => key.startsWith('mcp:'));
  const keys = [...ORDER.filter((key) => tallies.has(key)), ...servers];
  const texts = keys.map((key) => {
    if (key.startsWith('mcp:')) return `called ${key.slice(4)}`;
    const tally = tallies.get(key)!;
    return phrases[key as Category](tally.targets.size + tally.anonymous);
  });
  const shown =
    texts.length > MAX_PARTS + 1 ? [...texts.slice(0, MAX_PARTS), `${texts.length - MAX_PARTS} more`] : texts;
  return shown.join(', ');
}

/** "5 files, 2 searches": a collapsed run of reads and searches. */
export function exploreSummary(parts: readonly ToolPart[]): string {
  let files = 0;
  let searches = 0;
  for (const part of parts) {
    if (toolKind(part.toolName) === 'read') files++;
    else searches++;
  }
  return [files ? plural(files, 'file') : '', searches ? plural(searches, 'search', 'searches') : '']
    .filter(Boolean)
    .join(', ');
}

export interface GroupLabel {
  readonly verb: string;
  readonly target: string;
  /** What the calls all are: reads and searches together, or one kind of call. Left out for a mix. */
  readonly kind?: ToolKind | 'explore';
}

const GOING: Record<string, string> = {
  Explored: 'Exploring',
  Edited: 'Editing',
  Read: 'Reading',
  Searched: 'Searching',
  Listed: 'Listing',
  Ran: 'Running',
  Fetched: 'Fetching',
  Generated: 'Generating',
  Published: 'Publishing',
  Called: 'Calling',
};

/**
 * What a folded run of calls says: "Explored 5 files, 2 searches" for reads and searches, else the words of the
 * turn's own summary, "Edited 2 files, ran 3 commands". `going`: one of them is still in progress, so the row leads
 * with "Running", "Exploring".
 */
export function groupLabel(parts: readonly ToolPart[], going = false): GroupLabel {
  const kinds = new Set(parts.map((part) => toolKind(part.toolName)));
  const explores = [...kinds].every((kind) => EXPLORE_KINDS.has(kind));
  const summary = explores ? `Explored ${exploreSummary(parts)}` : turnSummary(parts) || phrases.tool(parts.length);
  const [first = '', ...rest] = summary.split(' ');
  const done = first.charAt(0).toUpperCase() + first.slice(1);
  const [kind] = kinds;
  return {
    verb: going ? (GOING[done] ?? done) : done,
    target: rest.join(' '),
    ...(explores ? { kind: 'explore' as const } : kinds.size === 1 && kind && { kind }),
  };
}

const FILE_KINDS: ReadonlySet<ToolKind> = new Set(['read', 'edit', 'write']);

/**
 * What a run says while the work may still add to it: what its latest call does. The call's own description when
 * it gives one ("Print the trace around the two events"), and for a call on a file the words of its row ("Reading",
 * "src/main.ts"). Other rows' words can be long or cryptic (a whole command, a pattern), so those runs keep their
 * counted summary.
 */
export function latestLabel(part: ToolPart, row: { verb: string; target: string }): GroupLabel | undefined {
  const kind = toolKind(part.toolName);
  const [first = '', ...rest] = argText(part, 'description').trim().split(/\s+/);
  if (first) return { verb: first, target: rest.join(' '), kind };
  return FILE_KINDS.has(kind) && row.target ? { verb: row.verb, target: row.target, kind } : undefined;
}
