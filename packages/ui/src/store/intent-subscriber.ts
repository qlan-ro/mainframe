/**
 * store/intent-subscriber.ts
 *
 * Subscribes to `open-file` and `reveal-file` surface intents and drives the
 * tab store + layout store accordingly.
 *
 * This module is a PURE side-effect bridge between the intent bus and the two
 * stores. It must be mounted once (in SurfaceHost, or the app root) and never
 * re-subscribed on state changes — the callbacks capture live store state via
 * `getState()` calls, not via closure.
 *
 * Path normalization (F1 fix): before opening a tab the raw intent path is
 * normalized via `toFileRef` against the active bases (worktreePath /
 * projectPath, pushed into `useActiveBasesStore` by `useActiveBases`). This
 * gives all flavors — absolute tool-card paths, base-relative tree paths,
 * file:// LSP URIs — the same canonical relative key in the pane model.
 *
 * Behaviour mirrored from 04-engine.jsx openTargetWS:
 *  - open-file: openFileTab(path, intent.mode ?? 'preview') in the workspace's
 *    first visible pane (`openFileTab` lights the surface itself). `mode: 'permanent'`
 *    is how the file-tree's commit gestures (double-click, accelerator-click,
 *    middle-click, "Keep open") request a pinned tab instead of the default
 *    preview. When the intent carries a `line`/`character` position, also
 *    stashes a reveal target in useEditorStore so CmEditor can scroll to it on
 *    mount.
 *  - reveal-file: ensure the workspace is visible and stash the path in
 *    useFilesStore.revealTarget; FileTree auto-expands ancestors and scrolls.
 */
import { pickViewerKind } from '@/features/viewers/viewer-kind';
import { fileOpenPaths, toFileRef, type FileBases } from '@/lib/files/file-ref';
import { getFileTree, type FileTreeEntry } from '@/lib/api/files';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { emitSurfaceIntent, onSurfaceIntent, type FileRevealScope } from './surface-intents';
import { useLayoutStore } from './layout';
import { filterRunByScope } from './run-scope-filter';
import { useUiPrefs } from './ui-prefs';
import { isWorkspaceFilesPanelOpen, useWorkspaceFilesPanel } from './workspace-files-panel';
import { useEditorStore } from './editor';
import { useFilesStore } from './files';
import { useOverlaysStore } from './overlays';
import { useActiveBasesStore } from './active-bases-store';
import type { FileTabKind } from './run-pane-file-tabs';

function ensureWorkspaceActive(): void {
  const state = useLayoutStore.getState();
  const { layout } = state;
  if (!layout.top.includes('workspace')) state.toggleSurface('workspace');
  emitSurfaceIntent({ type: 'activate-surface', surface: 'workspace' });
}

function showInFileTree(path: string): void {
  ensureWorkspaceActive();
  useWorkspaceFilesPanel.getState().setOpen(true);
  useFilesStore.getState().setRevealTarget(path);
}

function scopedFileRef(rawPath: string, bases: FileBases) {
  // The daemon resolves every relative read against the chat's worktree when it has one.
  return toFileRef(rawPath, { worktreePath: bases.worktreePath ?? bases.projectPath });
}

async function revealScopedFile(rawPath: string, scope: FileRevealScope, isLatest: () => boolean): Promise<void> {
  const active = useActiveBasesStore.getState();
  const { tree, bases, scopeKey } = active;
  if (!tree || scopeKey !== scope.scopeKey || tree.daemonId !== scope.daemonId) return;
  const isCurrent = () =>
    isLatest() && useActiveBasesStore.getState().tree === tree && getActiveDaemon().id === tree.daemonId;
  const ref = scopedFileRef(rawPath, bases);
  const segments = ref.relative.split('/');
  if (ref.isExternal || segments.some((piece) => !piece || piece === '.' || piece === '..')) return;

  try {
    const listings = new Map<string, FileTreeEntry[]>();
    let directory = '.';
    for (const [index, name] of segments.entries()) {
      if (!isCurrent()) return;
      const path = directory === '.' ? name : `${directory}/${name}`;
      const isFile = index === segments.length - 1;
      const entries = await getFileTree(tree.port, tree.projectId, directory, tree.chatId);
      if (!entries.some((entry) => entry.path === path && entry.type === (isFile ? 'file' : 'directory'))) return;
      listings.set(directory, entries);
      directory = path;
    }
    if (isCurrent()) {
      ensureWorkspaceActive();
      useFilesStore.setState({ revealTarget: null, verifiedReveal: { path: ref.relative, tree, listings } });
    }
  } catch {
    // A failed tree lookup cannot verify the target.
  }
}

/** The active session's launch scope, stamped onto every tab this subscriber opens. */
function activeScopeKey(): string | undefined {
  return useActiveBasesStore.getState().scopeKey ?? undefined;
}

/** Derive the tab kind for a file path using the viewer router's classifier. */
export function kindForPath(path: string): FileTabKind {
  const vk = pickViewerKind(path);
  if (vk === 'code') return 'code';
  return 'viewer';
}

/**
 * Register the `open-file` / `reveal-file` subscribers.
 * Returns an unsubscribe function — call it on component unmount.
 *
 * Designed to be called once from `useEffect(() => { return subscribeToFileIntents(); }, [])`.
 */
export function subscribeToFileIntents(): () => void {
  let revealRequest = 0;
  const unsubscribe = onSurfaceIntent((intent) => {
    if (intent.type === 'open-file') {
      const { path: rawPath, line, character } = intent;

      const { bases, scopeKey } = useActiveBasesStore.getState();
      const { path, alternatePath } = fileOpenPaths(rawPath, bases);
      const title = path.split('/').pop() ?? path;
      const kind = kindForPath(path);
      const layout = useLayoutStore.getState();
      const pane = filterRunByScope(layout.run, scopeKey)?.panes[0];
      layout.openFileTab(
        { kind, path, alternatePath, title, scopeKey: scopeKey ?? undefined },
        intent.mode ?? 'preview',
        pane?.id,
      );

      // Stash a reveal target if both line and character are provided.
      if (typeof line === 'number' && typeof character === 'number') {
        useEditorStore.getState().setRevealTarget(path, { line, character });
      }

      emitSurfaceIntent({ type: 'activate-surface', surface: 'workspace' });
      return;
    }

    if (intent.type === 'open-diff') {
      const { path: rawPath, original, modified } = intent;

      // Normalize to canonical base-relative path (same as open-file).
      const bases = useActiveBasesStore.getState().bases;
      const ref = toFileRef(rawPath, bases);
      const path = ref.relative;

      const title = path.split('/').pop() ?? path;

      // Pre-resolved sides (e.g. a chat Edit card) render the proposed
      // original-vs-modified diff directly; when absent, DiffTab fetches
      // HEAD-vs-working.
      useLayoutStore
        .getState()
        .openFileTab(
          { kind: 'diff', path, title, original, modified, scopeKey: activeScopeKey() },
          intent.mode ?? 'preview',
        );
      emitSurfaceIntent({ type: 'activate-surface', surface: 'workspace' });
      return;
    }

    if (intent.type === 'reveal-file') {
      const request = ++revealRequest;
      if (intent.scope) {
        void revealScopedFile(intent.path, intent.scope, () => request === revealRequest);
      } else {
        showInFileTree(toFileRef(intent.path, useActiveBasesStore.getState().bases).relative);
      }
      return;
    }

    if (intent.type === 'open-file-picker') {
      // Open the file-picker dialog. FilePickerDialog subscribes to this flag
      // via useFilesStore and renders the command-palette UI.
      useFilesStore.getState().setPickerOpen(true);
      return;
    }

    if (intent.type === 'open-search-palette') {
      useOverlaysStore.getState().setPaletteOpen(true);
      return;
    }

    if (intent.type === 'open-find-in-path') {
      useOverlaysStore.getState().setFindInPath({ scopePath: intent.scopePath, scopeType: intent.scopeType });
      return;
    }

    if (intent.type === 'open-review') {
      useOverlaysStore.getState().setReviewOpen(true);
      return;
    }

    if (intent.type === 'open-settings') {
      useUiPrefs.getState().setSidebarView('settings');
      return;
    }

    if (intent.type === 'toggle-sidebar') {
      useUiPrefs.getState().toggleSidebar();
      return;
    }

    if (intent.type === 'toggle-workspace-files') {
      // The toggle means "is the tree ON SCREEN", not just the panel flag:
      // with the panel open but the workspace surface unlit, the tree is
      // invisible — the click must show it (open + light), never close it.
      const { openByScope, setOpen } = useWorkspaceFilesPanel.getState();
      const open = isWorkspaceFilesPanelOpen(openByScope, activeScopeKey() ?? null);
      const { layout } = useLayoutStore.getState();
      const workspaceLit = layout.top.includes('workspace');
      if (open && workspaceLit) {
        setOpen(false);
      } else {
        setOpen(true);
        ensureWorkspaceActive();
      }
      return;
    }
  });
  return () => {
    revealRequest++;
    unsubscribe();
  };
}
