import { FileSearch, FolderOpen } from 'lucide-react';
import { resolvePath, type ResolvePathResult } from '@/lib/api/files';
import { dismissFileLoadError, reportFileLoadError } from '@/lib/files/file-load-error';
import { getActiveDaemon, subscribeActiveDaemon } from '@/lib/daemon/active-daemon';
import { useActiveBasesStore, type ActiveFileTree } from '@/store/active-bases-store';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { useDirectoryPicker } from './use-directory-picker';

// Missing files have contained=false. Only the read response decides whether the editor can save.
function tabPath({ basePath, absolute, relative }: ResolvePathResult) {
  if (relative.split('/').some((part) => !part || part === '.' || part === '..')) return absolute;
  const prefix = basePath.endsWith('/') ? basePath : basePath + '/';
  return absolute === prefix + relative ? relative : absolute;
}

async function resolveSelection(tree: ActiveFileTree, path: string, key: string, cancelled: () => boolean) {
  let result;
  try {
    result = await resolvePath(tree.port, tree.projectId, path, tree.chatId);
  } catch (error) {
    if (!cancelled()) reportFileLoadError(key, path, error instanceof Error ? error.message : String(error));
    return;
  }
  if (cancelled()) return;
  dismissFileLoadError(key);
  emitSurfaceIntent({ type: 'open-file', resolved: true, path: tabPath(result) });
}

async function browseWorkspaceFile() {
  const { tree, scopeKey } = useActiveBasesStore.getState();
  const daemon = getActiveDaemon();
  if (!tree || tree.daemonId !== daemon.id) return;

  const picker = useDirectoryPicker.getState();
  const selection = picker.pickDirectory({ mode: 'file' });
  const request = useDirectoryPicker.getState().pending;
  let cancelled = false;
  function checkScope() {
    const active = useActiveBasesStore.getState();
    const current = getActiveDaemon();
    if (
      current.id === daemon.id &&
      current.baseUrl === daemon.baseUrl &&
      active.tree === tree &&
      active.scopeKey === scopeKey
    )
      return;
    cancelled = true;
    if (useDirectoryPicker.getState().pending === request) picker.resolve(null);
  }

  const stopScope = useActiveBasesStore.subscribe(checkScope);
  const stopDaemon = subscribeActiveDaemon(checkScope);
  const stopPicker = useDirectoryPicker.subscribe(({ pending }) => {
    if (pending && pending !== request) cancelled = true;
  });
  try {
    const path = await selection;
    if (!path || cancelled) return;
    const key = JSON.stringify(['resolve', daemon.id, tree.projectId, scopeKey, path]);
    await resolveSelection(tree, path, key, () => cancelled);
  } finally {
    stopPicker();
    stopScope();
    stopDaemon();
  }
}

export const openFile = { id: 'open-file', label: 'Open file…', icon: FolderOpen, run: browseWorkspaceFile };
const searchFiles = {
  id: 'search-files',
  label: 'Search project files…',
  icon: FileSearch,
  run: () => emitSurfaceIntent({ type: 'open-file-picker' }),
};

export function workspaceFileActions(projectId?: string) {
  return projectId ? [openFile, searchFiles] : [searchFiles];
}
