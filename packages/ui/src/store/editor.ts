import { create } from 'zustand';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { daemonScopedKey } from '@/lib/daemon/daemon-scoped-storage';
import { fileOpenPaths, toFileRef, type FileBases } from '@/lib/files/file-ref';

function editorPathKey(path: string, bases: FileBases): string {
  // Only unresolved parent segments can give a tab two equivalent read paths.
  return path.split('/').includes('..') ? fileOpenPaths(path, bases).key : path;
}

export function editorViewKey(path: string, scopeKey: string | null, bases: FileBases = {}): string {
  return daemonScopedKey(JSON.stringify([scopeKey, editorPathKey(path, bases)]));
}

export function editorBufferKey(path: string, bases: FileBases & { projectId?: string }): string {
  const key = editorPathKey(path, bases);
  return daemonScopedKey(JSON.stringify([bases.projectId, bases.worktreePath ?? bases.projectPath, key]));
}

/** An HTML file's buffer, by where the daemon found it (`RunTab.htmlIdentity`): two paths can lead to one file. */
export function htmlBufferKey(htmlIdentity: string, projectId?: string, base?: string): string {
  return daemonScopedKey(JSON.stringify([projectId, base, htmlIdentity]));
}

interface BufferPlace {
  /** The folder the file was opened from. */
  base: string;
  path: string;
}

/** Reads back the keys of `editorBufferKey` and `htmlBufferKey`. Null for one that can't be read. */
function bufferPlace(key: string, daemonId: string): BufferPlace | null {
  const suffix = `::${daemonId}`;
  if (!key.endsWith(`]${suffix}`)) return null;
  try {
    const [, base, file] = JSON.parse(key.slice(0, -suffix.length)) as [unknown, unknown, string];
    const path: unknown = file.startsWith('["') ? (JSON.parse(file) as unknown[])[1] : file;
    return base && typeof base === 'string' && typeof path === 'string' ? { base, path } : null;
  } catch {
    return null;
  }
}

/** `''` for the folder itself, null for a path outside it. */
function pathIn(folder: string, path: string): string | null {
  const { relative, isExternal } = toFileRef(path, { worktreePath: folder });
  return isExternal ? null : relative;
}

function unsavedFiles(folder: string, daemonId: string, concerns: (place: BufferPlace) => boolean): string[] {
  const names = [...useEditorStore.getState().buffers].flatMap(([key, { dirty }]) => {
    const place = dirty ? bufferPlace(key, daemonId) : null;
    if (!place || !concerns(place)) return [];
    const file = toFileRef(place.path, { worktreePath: place.base }).absolute ?? place.path;
    return [pathIn(folder, file) ?? file];
  });
  return [...new Set(names)];
}

/** The unsaved files a session sees only while it runs in `folder`. */
export function unsavedFilesOpenedFrom(folder: string): string[] {
  return unsavedFiles(folder, getActiveDaemon().id, ({ base }) => pathIn(folder, base) === '');
}

/** The unsaved files that can't be saved once `folder` is deleted on that daemon, wherever they were opened from. */
export function unsavedFilesUnder(folder: string, daemonId = getActiveDaemon().id): string[] {
  return unsavedFiles(folder, daemonId, ({ base, path }) => {
    const file = toFileRef(path, { worktreePath: base }).absolute ?? path;
    return pathIn(folder, base) !== null || pathIn(folder, file) !== null;
  });
}

export interface EditorViewState {
  selectionAnchor: number;
  selectionHead: number;
  scrollTop: number;
}

/**
 * Per-file value cache. Populated when the editor first loads a file and kept
 * in sync with onChange. Phase 7 reads this to seed EditorTab without an
 * extra API call when the tab is already open in a background pane.
 */
export interface EditorBufferState {
  value: string;
  dirty: boolean;
  /** The file's content that `value` started from. */
  base?: string;
}

/**
 * Target position to reveal when an editor for a given path first mounts (or
 * when the reveal target changes). Stashed by intent-subscriber when an
 * `open-file` intent includes a `line`/`character` position. Consumed
 * (and cleared) by CmEditor as soon as the document is available.
 */
export interface RevealTarget {
  /** 0-based line number. */
  line: number;
  /** 0-based character offset within the line. */
  character: number;
}

/** Maximum number of entries kept in the buffers and viewStates caches. */
export const CACHE_CAP = 50;

/**
 * Evict the oldest (first-inserted) entry from a Map when its size exceeds
 * CACHE_CAP. Uses insertion-order iteration — Map guarantees this.
 */
function evictOldest<K, V>(map: Map<K, V>): Map<K, V> {
  if (map.size <= CACHE_CAP) return map;
  const firstKey = map.keys().next().value as K;
  const next = new Map(map);
  next.delete(firstKey);
  return next;
}

interface EditorStore {
  /** Selection and scroll per daemon, scope and file. */
  viewStates: Map<string, EditorViewState>;
  /** in-memory value cache per daemon, project, worktree and path */
  buffers: Map<string, EditorBufferState>;
  revealTargets: Map<string, RevealTarget>;

  saveViewState: (path: string, state: EditorViewState) => void;
  getViewState: (path: string) => EditorViewState | undefined;

  setBuffer: (path: string, value: string, dirty?: boolean) => void;
  /** Keeps the unsaved edit as one made to `base`. */
  rebaseBuffer: (path: string, base: string) => void;
  getBuffer: (path: string) => EditorBufferState | undefined;
  clearBuffer: (path: string) => void;

  /** Stash a reveal target for the given path (called by intent-subscriber). */
  setRevealTarget: (path: string, target: RevealTarget) => void;
  /** Read (but do not clear) the reveal target for a path. */
  getRevealTarget: (path: string) => RevealTarget | undefined;
  /** Consume (read + clear) the reveal target for a path. */
  consumeRevealTarget: (path: string) => RevealTarget | undefined;
}

export const useEditorStore = create<EditorStore>()((set, get) => ({
  viewStates: new Map(),
  buffers: new Map(),
  revealTargets: new Map(),

  saveViewState(path, state) {
    set((prev) => {
      const draft = new Map(prev.viewStates);
      draft.set(path, state);
      return { viewStates: evictOldest(draft) };
    });
  },

  getViewState(path) {
    return get().viewStates.get(path);
  },

  setBuffer(path, value, dirty = false) {
    set((prev) => {
      const draft = new Map(prev.buffers);
      draft.set(path, { value, dirty, base: dirty ? prev.buffers.get(path)?.base : value });
      return { buffers: evictOldest(draft) };
    });
  },

  rebaseBuffer(path, base) {
    set((prev) => {
      const buffer = prev.buffers.get(path);
      return buffer ? { buffers: new Map(prev.buffers).set(path, { ...buffer, base }) } : prev;
    });
  },

  getBuffer(path) {
    return get().buffers.get(path);
  },

  clearBuffer(path) {
    set((prev) => {
      const next = new Map(prev.buffers);
      next.delete(path);
      return { buffers: next };
    });
  },

  setRevealTarget(path, target) {
    set((prev) => {
      const next = new Map(prev.revealTargets);
      next.set(path, target);
      return { revealTargets: evictOldest(next) };
    });
  },

  getRevealTarget(path) {
    return get().revealTargets.get(path);
  },

  consumeRevealTarget(path) {
    const target = get().revealTargets.get(path);
    if (target === undefined) return undefined;
    set((prev) => {
      const next = new Map(prev.revealTargets);
      next.delete(path);
      return { revealTargets: evictOldest(next) };
    });
    return target;
  },
}));
