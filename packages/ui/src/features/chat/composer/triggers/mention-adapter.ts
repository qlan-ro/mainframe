/**
 * `@`-mention trigger adapter — desktop-parity, mode-aware.
 *
 * The trigger engine calls `search(body)` where `body` is the text after `@`
 * (whitespace-bounded, slashes included). We classify it the same way
 * desktop's `parseAtToken` does:
 *   - no slash → FUZZY: agents (from the preloaded provider list) +
 *     referenceable sessions (from the caller) + project file fuzzy-search
 *     (`searchFiles`).
 *   - `dir/leaf` where dir is `/…` or `~…` → FILESYSTEM autocomplete
 *     (`browseFilesystem`) — browses the real filesystem.
 *   - `dir/leaf` otherwise → PROJECT-TREE autocomplete (`getFileTree`).
 *
 * Async sources are bridged to the synchronous adapter via a query-keyed cache
 * (mirrors the original file cache): `request(body)` fires the right fetch, at
 * most once per key every `FRESH_MS`, and notifies subscribers of a changed
 * answer; `getItems(body)` reads the cache synchronously.
 *
 * Directory items keep the `@dir/` token OPEN for drill-down (see
 * `mentionDirectiveFormatter`); files/agents close it.
 */
import { closestNames } from './command-trigger-wiring';
import type { AgentConfig } from '@qlan-ro/mainframe-types';
import type { FileResult, FileTreeEntry } from '@/lib/api/files';
import type { TriggerAdapter, TriggerItem } from '@/components/trigger-engine/types';

// ---------------------------------------------------------------------------
// Token classification (mirrors desktop parse-at-token body logic + isFilesystemDir)
// ---------------------------------------------------------------------------

type Classified =
  | { mode: 'fuzzy'; query: string }
  | { mode: 'tree'; dir: string; leaf: string }
  | { mode: 'fs'; dir: string; leaf: string };

export function classifyMention(token: string): Classified {
  // A quoted token (`@"my dir/fi`, see `mentionDirectiveFormatter`) searches its unquoted text.
  const body = token.startsWith('"') ? token.slice(1).replace(/"$/u, '') : token;
  const lastSlash = body.lastIndexOf('/');
  if (lastSlash === -1) return { mode: 'fuzzy', query: body };
  const rawDir = body.slice(0, lastSlash);
  const dir = rawDir !== '' ? rawDir : body.startsWith('/') ? '/' : '.';
  const leaf = body.slice(lastSlash + 1);
  return dir.startsWith('/') || dir.startsWith('~') ? { mode: 'fs', dir, leaf } : { mode: 'tree', dir, leaf };
}

const folderOf = (path: string) => path.slice(0, path.lastIndexOf('/') + 1).replace(/\/$/u, '');
const pathItem = (path: string) => fileItem({ path, name: path.split('/').pop() || path });
const fileItem = (f: Pick<FileResult, 'path' | 'name'>): TriggerItem => ({
  id: f.path,
  type: 'file',
  label: f.name,
  description: folderOf(f.path),
});
const treeItem = (e: FileTreeEntry): TriggerItem => ({
  id: e.path,
  type: e.type === 'directory' ? 'directory' : 'file',
  label: e.name,
  description: folderOf(e.path),
});
const agentItem = (a: AgentConfig): TriggerItem => ({
  id: a.name,
  type: 'agent',
  label: a.name,
  description: a.description,
});

// ---------------------------------------------------------------------------
// Cache (async sources → sync reads)
// ---------------------------------------------------------------------------

export interface MentionCacheDeps {
  sessionFiles?: (() => Promise<string[]>) | undefined;
  searchFiles: (q: string) => Promise<FileResult[]>;
  getFileTree: (dir: string) => Promise<FileTreeEntry[]>;
  browseFilesystem: (dir: string) => Promise<FileTreeEntry[]>;
}

export interface MentionCache {
  /** Items for the parsed body, read synchronously from cache (agents merged by the adapter). */
  getItems(body: string): TriggerItem[];
  /** Kick off the fetch for the parsed body unless a fresh answer is held. */
  request(body: string): void;
  /** Whether the first items for the parsed body are still being fetched. */
  isSearching(body: string): boolean;
  subscribe(listener: () => void): () => void;
}

/** Cache key + fetch for a classified body. Null = nothing to fetch. */
function fetchPlan(deps: MentionCacheDeps, c: Classified): { key: string; run: () => Promise<TriggerItem[]> } | null {
  if (c.mode === 'fuzzy') {
    const session = deps.sessionFiles;
    if (c.query === '')
      return session ? { key: 'session', run: () => session().then((paths) => paths.map(pathItem)) } : null;
    return { key: `f:${c.query}`, run: () => deps.searchFiles(c.query).then((r) => r.map(fileItem)) };
  }
  if (c.mode === 'fs')
    return { key: `b:${c.dir}`, run: () => deps.browseFilesystem(c.dir).then((r) => r.map(treeItem)) };
  return { key: `t:${c.dir}`, run: () => deps.getFileTree(c.dir).then((r) => r.map(treeItem)) };
}

const FRESH_MS = 2000;
/** A search this slow may never answer: nothing waits for it any longer, and the next request replaces it. */
const MAX_WAIT_MS = 5000;

interface Fetch {
  startedAt: number;
  /** It replaces one that never answered. Nothing waits again, or a list that keeps changing would hold Enter for good. */
  retry: boolean;
}

interface CachedItems {
  items: TriggerItem[];
  /** When the request that found them started. */
  startedAt: number;
  loadedAt: number;
}

/** In any order: the daemon's file search does not sort what it finds. */
function sameItems(a: TriggerItem[], b: TriggerItem[]): boolean {
  const ids = new Set(a.map(({ id }) => id));
  return a.length === b.length && b.every(({ id }) => ids.has(id));
}

export function createMentionCache(deps: MentionCacheDeps): MentionCache {
  const cache = new Map<string, CachedItems>();
  const inflight = new Map<string, Fetch>();
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((l) => l());

  return {
    request: (body) => {
      const plan = fetchPlan(deps, classifyMention(body));
      if (!plan) return;
      const running = inflight.get(plan.key);
      if (running && Date.now() - running.startedAt < MAX_WAIT_MS) return;
      const held = cache.get(plan.key);
      if (held && Date.now() - held.loadedAt < FRESH_MS) return;
      const current: Fetch = { startedAt: Date.now(), retry: running !== undefined };
      inflight.set(plan.key, current);
      const settle = () => {
        if (inflight.get(plan.key) === current) inflight.delete(plan.key);
      };
      plan.run().then(
        (items) => {
          settle();
          const last = cache.get(plan.key);
          if (last && last.startedAt > current.startedAt) return;
          const unchanged = last && sameItems(last.items, items) ? last.items : undefined;
          cache.set(plan.key, { items: unchanged ?? items, startedAt: current.startedAt, loadedAt: Date.now() });
          // The same files in another order would only shuffle the rows.
          if (!unchanged) emit();
        },
        (err: unknown) => {
          console.warn('[mention] fetch failed', err);
          settle();
        },
      );
    },
    getItems: (body) => {
      const c = classifyMention(body);
      const plan = fetchPlan(deps, c);
      const items = plan ? (cache.get(plan.key)?.items ?? []) : [];
      // Autocomplete: filter the cached directory listing by the current leaf.
      if (c.mode === 'tree' || c.mode === 'fs') {
        const leaf = c.leaf.toLowerCase();
        return leaf ? items.filter((it) => it.label.toLowerCase().startsWith(leaf)) : items;
      }
      return items;
    },
    isSearching: (body) => {
      const key = fetchPlan(deps, classifyMention(body))?.key;
      const running = key === undefined || cache.has(key) ? undefined : inflight.get(key);
      return running !== undefined && !running.retry && Date.now() - running.startedAt < MAX_WAIT_MS;
    },
    subscribe: (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
}

// ---------------------------------------------------------------------------
// Adapter
// ---------------------------------------------------------------------------

/** Stable identity — an inline `[]` default would churn the adapter memo every render. */
export const NO_SESSIONS: readonly TriggerItem[] = [];

export function buildMentionTriggerAdapter(
  cache: MentionCache,
  agents: AgentConfig[],
  sessions: readonly TriggerItem[] = NO_SESSIONS,
  openFiles: readonly string[] = [],
): TriggerAdapter {
  const items = (body: string): TriggerItem[] => {
    cache.request(body);
    const cached = cache.getItems(body);
    const c = classifyMention(body);
    if (c.mode !== 'fuzzy')
      return cached.map((item) => ({ ...item, section: item.type === 'directory' ? 'Folders' : 'Files' }));
    const q = c.query.toLowerCase();
    const matched = agents
      .filter((a) => !q || a.name.toLowerCase().includes(q) || a.description?.toLowerCase().includes(q))
      .map(agentItem);
    const matchedSessions = sessions.filter((s) => !q || s.label.toLowerCase().includes(q));
    const changed = new Set(cached.slice(0, 5).map((f) => f.id));
    const files = q ? cached : [...new Set([...changed, ...openFiles])].map(pathItem);
    return closestNames([...files, ...matchedSessions, ...matched], q).map((item) => {
      if (item.type === 'file') {
        return { ...item, section: q ? 'Files' : changed.has(item.id) ? 'Changed files' : 'Open tabs' };
      }
      const section = item.type === 'session' ? 'Sessions' : item.type === 'agent' ? 'Agents' : 'Bots';
      return { ...item, section };
    });
  };
  return {
    categories: () => [],
    categoryItems: () => items(''),
    search: (q) => items(q),
    isSearching: cache.isSearching,
  };
}
