import type { ArtifactLocation } from './artifact-tab';
import type { TabMode } from './run-pane';
import type { SettingsTab } from './settings';

export interface FileRevealScope {
  scopeKey: string;
  daemonId: string;
}

export type SurfaceIntent =
  /** `mode` requests a permanent tab; omitted (or 'preview') keeps today's preview behavior. */
  | {
      type: 'open-file';
      path: string;
      source?: true;
      resolved?: true;
      line?: number;
      character?: number;
      mode?: TabMode;
    }
  | { type: 'open-diff'; path: string; original?: string; modified?: string; mode?: TabMode }
  | { type: 'reveal-file'; path: string; resolved?: true; scope?: FileRevealScope }
  | { type: 'activate-surface'; surface: 'chat' | 'workspace' }
  /** Trigger the file-open picker / command palette. */
  | { type: 'open-file-picker' }
  /** Spawn a new terminal in the workspace (optionally targeting a pane). */
  | { type: 'new-terminal'; paneId?: string }
  | { type: 'open-artifact-tab'; title: string; target: ArtifactLocation }
  /**
   * Open (or focus) a URL tab in the workspace (optionally targeting a pane).
   * Omit `url` for a blank tab — it renders the address bar with nothing loaded,
   * which is what ⌘T opens. `title` names the tab; omit it to label it by host.
   */
  | { type: 'open-url-tab'; url?: string; paneId?: string; title?: string }
  /** Open the global search / command palette overlay. */
  | { type: 'open-search-palette' }
  /** Open the find-in-path overlay scoped to a file or directory. */
  | { type: 'open-find-in-path'; scopePath: string; scopeType: 'file' | 'directory' }
  /** Open the review modal overlay. */
  | { type: 'open-review' }
  /** Open Settings, at `tab` when given. */
  | { type: 'open-settings'; tab?: SettingsTab }
  /** Toggle the left sidebar. */
  | { type: 'toggle-sidebar' }
  /** Toggle the workspace surface's local Files sidebar (expands → also lights the workspace). */
  | { type: 'toggle-workspace-files' };

type Listener = (intent: SurfaceIntent) => void;

const listeners = new Set<Listener>();

export function emitSurfaceIntent(intent: SurfaceIntent): void {
  for (const fn of listeners) fn(intent);
}

/** Subscribe to surface intents. Returns an unsubscribe function. */
export function onSurfaceIntent(cb: Listener): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}
