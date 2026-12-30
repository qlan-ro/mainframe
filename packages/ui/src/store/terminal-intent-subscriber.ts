/**
 * store/terminal-intent-subscriber.ts
 *
 * The sanctioned cross-store bridge for the `new-terminal` surface intent.
 * Mounted once in SurfaceHost alongside subscribeToFileIntents. Reads the
 * active bases + the cached homedir, resolves the cwd, creates the PTY+xterm
 * via the feature (which knows nothing about layout), then adds the RunTab.
 *
 * Features never import layout/ — this module is the boundary.
 */
import { disposeCachedTerminal } from '@/features/terminal/terminal-cache-lifecycle';
import { requestTerminalFocus } from '@/features/terminal/terminal-focus';
import { resolveCwd } from '@/features/terminal/terminal-cwd';
import { shortPath } from '@/lib/files/short-path';
import { chatControllerRegistry } from '@/features/sessions/runtime/chat-controller-registry';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { errorMessage } from '@/lib/error-message';
import { getHost } from '@/lib/host';
import { mfToast } from '@/lib/toast';
import { onSurfaceIntent, type SurfaceIntent } from './surface-intents';
import { useActiveBasesStore } from './active-bases-store';
import { useLayoutStore } from './layout';

// Cache the homedir once — it never changes during a session.
let homedirCache: string | null = null;

async function cachedHomedir(): Promise<string> {
  if (homedirCache === null) homedirCache = await getHost().app.getHomedir();
  return homedirCache;
}

export function subscribeToTerminalIntents(): () => void {
  return onSurfaceIntent((intent) => {
    if (intent.type !== 'new-terminal') return;
    void spawnTerminal(intent);
  });
}

/** The first send gives an unsent session its real id, and its controller is found under both. */
function isSameSession(asked: string | null, active: string | null): boolean {
  if (asked === active) return true;
  const controller = asked && chatControllerRegistry.get(asked);
  return !!controller && !!active && controller === chatControllerRegistry.get(active);
}

type NewTerminal = Extract<SurfaceIntent, { type: 'new-terminal' }>;

async function spawnTerminal({ paneId, folder, command }: NewTerminal): Promise<void> {
  try {
    const { bases, scopeKey } = useActiveBasesStore.getState();
    const { worktreePath, projectPath } = bases;
    const daemonId = getActiveDaemon().id;
    const askedFor = useLayoutStore.getState().activeSessionId;
    const homedir = await cachedHomedir();
    const cwd = folder ?? resolveCwd({ worktreePath, projectPath, homedir });

    // xterm loads with the first terminal, not with the app.
    const { createTerminalSession } = await import('@/features/terminal/create-terminal');
    const { id, title } = await createTerminalSession({ cwd, cols: 80, rows: 24, typed: command });

    const { activeSessionId } = useLayoutStore.getState();
    if (getActiveDaemon().id !== daemonId || !isSameSession(askedFor, activeSessionId)) {
      disposeCachedTerminal(id);
      return;
    }

    // Ensure the workspace surface is visible before adding the tab.
    const layoutStore = useLayoutStore.getState();
    const { layout } = layoutStore;
    if (!layout.top.includes('workspace')) layoutStore.toggleSurface('workspace');

    // addRunTab returns false when an explicit paneId was given but that pane
    // was closed during the async create above (M6). The terminal is already
    // live — dispose it (kills the PTY via the disposer) so it doesn't orphan.
    const added = useLayoutStore
      .getState()
      .addRunTab(
        { id, kind: 'terminal', title, daemonId, folder: shortPath(cwd, homedir), scopeKey: scopeKey ?? undefined },
        paneId,
      );
    if (added) {
      requestTerminalFocus(id);
    } else {
      disposeCachedTerminal(id);
    }
  } catch (err) {
    console.warn('[terminal-intent] failed to spawn terminal', err);
    mfToast.error('Couldn’t open a terminal', { description: errorMessage(err) });
  }
}
