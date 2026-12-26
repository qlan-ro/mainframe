/**
 * viewer-file-path.ts
 *
 * Resolves a viewer's `path` prop to the absolute on-disk path that the native
 * file actions (Reveal in Finder, open with the default app) need, and gates
 * those actions on the file being reachable from this machine.
 *
 * Viewer paths are often worktree/project-relative (`src/spec.pdf`). They are
 * joined against the active bases from `useActiveBasesStore` — worktree first,
 * then project, the same precedence the tab used to relativize them. Absolute
 * paths (including external files) pass through. A relative path with no known
 * base resolves to null.
 */
import { useEffect, useState } from 'react';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useDaemonIsLocal } from '@/lib/daemon/use-daemon-is-local';
import { errorMessage } from '@/lib/error-message';
import { useHost } from '@/lib/host';
import { mfToast } from '@/lib/toast';
import { useActiveBasesStore } from '@/store/active-bases-store';

export function useViewerAbsolutePath(path: string | null): string | null {
  const bases = useActiveBasesStore((s) => s.bases);
  if (!path) return null;
  if (path.startsWith('/')) return path;
  const base = bases.worktreePath ?? bases.projectPath;
  return base ? `${base.replace(/\/$/u, '')}/${path}` : null;
}

/** Why this Mac can't show a file of the worker in use. */
export const fileElsewhere = () => `The file is on ${getActiveDaemon().label}, another worker.`;

export type NativeFileAction = 'reveal' | 'open' | 'browser';

function useFileActionRestriction(path: string | null, action: NativeFileAction) {
  const host = useHost();
  const local = useDaemonIsLocal();
  const checkHome = local && action === 'browser';
  const [home, setHome] = useState<string>();
  useEffect(() => {
    if (!checkHome) return;
    let active = true;
    void host.app
      .getHomedir()
      .catch(() => '')
      .then((path) => {
        if (active) setHome(path);
      });
    return () => {
      active = false;
    };
  }, [checkHome, host]);

  if (!local) return fileElsewhere();
  if (action !== 'browser') return path ? null : 'The project folder of this file isn’t known.';
  if (!path) return 'Open in browser requires a loaded local file';
  if (home === undefined) return 'Checking file location…';
  if (!home.startsWith('/')) return 'Could not verify your home folder';
  return path.startsWith(home.replace(/\/+$/, '') + '/') ? null : 'This file is outside your home folder';
}

interface NativeFileActionState {
  /** Why the action is unavailable, or null when it can run. */
  disabledReason: string | null;
  run: () => Promise<void>;
}

/**
 * A native file action on the viewer's file: `reveal` shows it in Finder,
 * `open` uses its default app. Browser previews supply a canonical path,
 * so we can check the native home folder restriction before launch.
 */
export function useNativeFileAction(path: string | null, action: NativeFileAction): NativeFileActionState {
  const host = useHost();
  const absolutePath = useViewerAbsolutePath(path);
  const disabledReason = useFileActionRestriction(absolutePath, action);

  async function run() {
    if (disabledReason !== null || absolutePath === null) return;
    try {
      if (action === 'reveal') await host.fs.showItemInFolder(absolutePath);
      else await host.fs.openPath(absolutePath);
    } catch (err) {
      const title = action === 'browser' ? 'Could not open in browser' : `Could not ${action} file`;
      mfToast.error(title, { description: errorMessage(err) });
    }
  }

  return { disabledReason, run };
}
