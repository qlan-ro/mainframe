import { FileSearch, FolderOpen } from 'lucide-react';
import { getActiveDaemon, subscribeActiveDaemon } from '@/lib/daemon/active-daemon';
import { useActiveBasesStore } from '@/store/active-bases-store';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { useDirectoryPicker } from './use-directory-picker';

async function browseWorkspaceFile() {
  const { tree, scopeKey } = useActiveBasesStore.getState();
  if (!tree || tree.daemonId !== getActiveDaemon().id) return;

  const { daemonId, projectId } = tree;
  const picker = useDirectoryPicker.getState();
  const selection = picker.pickDirectory({ mode: 'file' });
  const request = useDirectoryPicker.getState().pending;
  let cancelled = false;
  function checkScope() {
    const active = useActiveBasesStore.getState();
    if (
      getActiveDaemon().id === daemonId &&
      active.tree?.daemonId === daemonId &&
      active.tree.projectId === projectId &&
      active.scopeKey === scopeKey
    )
      return;
    cancelled = true;
    if (useDirectoryPicker.getState().pending === request) picker.resolve(null);
  }

  const stopScope = useActiveBasesStore.subscribe(checkScope);
  const stopDaemon = subscribeActiveDaemon(checkScope);
  const path = await selection;
  stopScope();
  stopDaemon();
  if (path && !cancelled) emitSurfaceIntent({ type: 'open-file', path });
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
