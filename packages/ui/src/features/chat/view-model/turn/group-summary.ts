/**
 * What a folded run of calls says (`GroupRow`), as the Codex desktop app's activity group does: one phrase per
 * category in a fixed order, whatever order the calls came in, joined as a list ("Read files, ran commands"). The
 * first phrase is in sentence case, the rest lowercase, joined by commas as a unit list is; no count of steps. Pure.
 *
 * Order: integrations (MCP servers, as they come), file changes, exploration (reads, searches, listings, and commands
 * that only read or search), commands, web searches, fetched pages, then each other tool as it comes.
 */
import { EXPLORE_KINDS, toolKind, type ToolKind } from './tool-kind';
import { commandSummary, mcpName } from './tool-values';
import type { ToolPart } from './types';
import { normalizedPath } from './file-summary';
import { record } from './values';

type Category = 'integration' | 'edit' | 'explore' | 'shell' | 'web' | 'fetch' | 'tool';
const ORDER: readonly Category[] = ['integration', 'edit', 'explore', 'shell', 'web', 'fetch', 'tool'];

/** The kind whose icon the group shows when the category leads. */
export type GroupKind = ToolKind | 'explore';

interface Entry {
  readonly category: Category;
  /** Integrations and other tools: one phrase each, by name. */
  readonly name?: string;
  /** A file change: the file, so a file edited twice counts once. */
  readonly file?: string;
  readonly kind: GroupKind;
}

function entryOf(part: ToolPart): Entry | undefined {
  const kind = toolKind(part.toolName);
  if (kind === 'mcp') return { category: 'integration', name: mcpName(part.toolName).server, kind };
  if (kind === 'edit' || kind === 'write')
    return { category: 'edit', file: normalizedPath(record(part.args)?.file_path) || part.toolCallId, kind: 'edit' };
  if (EXPLORE_KINDS.has(kind)) return { category: 'explore', kind: 'explore' };
  if (kind === 'shell') {
    const only = commandSummary(part)?.kind;
    return only === 'read' || only === 'grep' || only === 'list'
      ? { category: 'explore', kind: 'explore' }
      : { category: 'shell', kind };
  }
  if (kind === 'web-search') return { category: 'web', kind };
  if (kind === 'fetch') return { category: 'fetch', kind };
  if (
    kind === 'subagent' ||
    kind === 'delegate' ||
    kind === 'workflow' ||
    kind === 'artifact' ||
    kind === 'html-preview'
  )
    return undefined;
  return { category: 'tool', name: part.toolName, kind };
}

const many = (n: number, one: string, more: string) => (n === 1 ? one : more);

function phrase(category: Category, entries: readonly Entry[]): string[] {
  switch (category) {
    case 'integration':
    case 'tool': {
      const names = [...new Set(entries.map((entry) => entry.name!))];
      return names.map((name) => `${category === 'integration' ? 'Used' : 'Called'} ${name}`);
    }
    case 'edit':
      return [many(new Set(entries.map((entry) => entry.file)).size, 'Edited a file', 'Edited files')];
    case 'explore':
      return ['Read files'];
    case 'shell':
      return [many(entries.length, 'Ran a command', 'Ran commands')];
    case 'web':
      return ['Searched the web'];
    case 'fetch':
      return [many(entries.length, 'Fetched a page', 'Fetched pages')];
  }
}

const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

export interface GroupSummary {
  /** "Read files, ran commands". */
  readonly label: string;
  /** The first category's kind: what the row's icon shows. */
  readonly kind?: GroupKind;
}

export function groupSummary(parts: readonly ToolPart[]): GroupSummary {
  const entries = parts.map(entryOf).filter((entry): entry is Entry => entry !== undefined);
  const byCategory = new Map<Category, Entry[]>();
  for (const entry of entries) {
    const bucket = byCategory.get(entry.category);
    if (bucket) bucket.push(entry);
    else byCategory.set(entry.category, [entry]);
  }
  const present = ORDER.filter((category) => byCategory.has(category));
  const phrases = present.flatMap((category) => phrase(category, byCategory.get(category)!));
  if (!phrases.length) return { label: many(parts.length, 'Called a tool', 'Called tools') };
  const lead = byCategory.get(present[0]!)![0]!;
  return { label: phrases.map((text, index) => (index ? lower(text) : text)).join(', '), kind: lead.kind };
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
