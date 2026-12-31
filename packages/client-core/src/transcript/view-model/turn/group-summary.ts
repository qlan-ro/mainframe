/**
 * What a folded run of calls says (`GroupRow`), as shadcn Trace's Whole Turn does: per-kind counts in the order of
 * weight, then its failures ("Ran 2 commands, 1 failed", "Edited 2 files, called Linear 2 times"). A file counts once
 * however often it was touched, and a command that only read or searched counts as what it did. Pure.
 */
import { isComputerRowTool } from '@qlan-ro/mainframe-types';
import { normalizedPath } from './file-summary';
import { toolKind, type ToolKind } from './tool-kind';
import { commandSummary, mcpName } from './tool-values';
import type { ToolPart } from './types';
import { displayText, record } from './values';

const MAX_PARTS = 3;

type Category = 'edit' | 'read' | 'grep' | 'list' | 'shell' | 'fetch' | 'web' | 'computer' | 'tool';
const ORDER: readonly Category[] = ['edit', 'read', 'grep', 'list', 'shell', 'fetch', 'web', 'computer', 'tool'];
/** The kind whose icon the row shows when the category leads. */
const KINDS: Record<Category, ToolKind> = {
  edit: 'edit',
  read: 'read',
  grep: 'grep',
  list: 'list',
  shell: 'shell',
  fetch: 'fetch',
  web: 'web-search',
  computer: 'computer',
  tool: 'unknown',
};
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const phrases: Record<Category, (n: number) => string> = {
  edit: (n) => `edited ${plural(n, 'file')}`,
  read: (n) => `read ${plural(n, 'file')}`,
  grep: (n) => `searched ${plural(n, 'pattern')}`,
  list: (n) => `listed ${plural(n, 'folder')}`,
  shell: (n) => `ran ${plural(n, 'command')}`,
  fetch: (n) => `fetched ${plural(n, 'page')}`,
  web: (n) => `searched the web${n === 1 ? '' : ` ${plural(n, 'time')}`}`,
  computer: (n) => `used a Mac app${n === 1 ? '' : ` ${plural(n, 'time')}`}`,
  tool: (n) => `called ${plural(n, 'tool')}`,
};

/** The category a call counts under, and the one target it counts once for. Child work and artifacts have rows of their own. */
function classify(part: ToolPart): { key: Category | `mcp:${string}`; target?: string } | undefined {
  const args = record(part.args) ?? {};
  const kind = toolKind(part.toolName);
  switch (kind) {
    case 'subagent':
    case 'delegate':
    case 'workflow':
    case 'artifact':
    case 'html-preview':
    case 'artifact-draft':
    case 'shown-result':
      return undefined;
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
    case 'computer':
      return isComputerRowTool(part.toolName) ? { key: kind } : undefined;
    case 'shell': {
      const summary = commandSummary(part);
      return summary ? { key: summary.kind, target: summary.target } : { key: 'shell' };
    }
    case 'web-search':
      return { key: 'web' };
    case 'mcp':
      return { key: `mcp:${mcpName(part.toolName).server}` };
    case 'fetch':
      return { key: kind };
    default:
      return { key: 'tool' };
  }
}

export interface GroupSummary {
  /** "Ran 2 commands, 1 failed", "Edited 2 files, 1 denied". */
  readonly label: string;
  /** The first category's kind: what the row's icon shows. */
  readonly kind?: ToolKind;
}

/** `denied`: calls refused before they ran. They are counted beside the failures, never as failures (#563). */
export function groupSummary(parts: readonly ToolPart[], failed = 0, denied = 0): GroupSummary {
  const tallies = new Map<string, { targets: Set<string>; anonymous: number; calls: number }>();
  for (const part of parts) {
    const entry = classify(part);
    if (!entry) continue;
    const tally = tallies.get(entry.key) ?? { targets: new Set<string>(), anonymous: 0, calls: 0 };
    tally.calls++;
    if (entry.target) tally.targets.add(entry.target);
    else tally.anonymous++;
    tallies.set(entry.key, tally);
  }
  const servers = [...tallies.keys()].filter((key) => key.startsWith('mcp:'));
  const keys = [...ORDER.filter((key) => tallies.has(key)), ...servers];
  const texts = keys.map((key) => {
    const tally = tallies.get(key)!;
    const count = tally.targets.size + tally.anonymous;
    if (key.startsWith('mcp:')) return `called ${key.slice(4)}${count === 1 ? '' : ` ${plural(count, 'time')}`}`;
    return phrases[key as Category](count);
  });
  const folded = keys.slice(MAX_PARTS).reduce((calls, key) => calls + tallies.get(key)!.calls, 0);
  const shown = texts.length > MAX_PARTS + 1 ? [...texts.slice(0, MAX_PARTS), `${folded} more calls`] : texts;
  if (failed) shown.push(`${failed} failed`);
  if (denied) shown.push(`${denied} denied`);
  const text = shown.join(', ') || `called ${plural(parts.length, 'tool')}`;
  const lead = keys[0];
  return {
    label: text.charAt(0).toUpperCase() + text.slice(1),
    kind: lead === undefined ? undefined : lead.startsWith('mcp:') ? 'mcp' : KINDS[lead as Category],
  };
}

/** The present-tense words of a call that runs, by its kind, when its row's own verb is not the one to show. */
export const RUNNING_VERBS: Partial<Record<ToolKind, string>> = {
  read: 'Reading',
  edit: 'Editing',
  write: 'Writing',
  glob: 'Searching',
  grep: 'Searching',
  list: 'Listing',
  'web-search': 'Searching the web',
  fetch: 'Fetching',
  shell: 'Running',
  mcp: 'Calling',
};
