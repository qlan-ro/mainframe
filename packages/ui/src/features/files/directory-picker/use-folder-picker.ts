import { useState, useSyncExternalStore } from 'react';
import { HOME_PATH, usePickerTree } from '@/components/overlays/directory-picker/use-picker-tree';
import { getActiveDaemon, subscribeActiveDaemon } from '@/lib/daemon/active-daemon';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { useRecentDirectories } from '@/store/recent-directories';
import { folderName, folderParent } from '../../projects/folder-name';
import { useHomeFolder } from '../../projects/home-folder';
import { useDirectoryPicker, type PickRequest } from '../use-directory-picker';
import { isPath } from './FolderField';
import type { FolderGroup } from './FolderRows';
import { useFolderSuggestions } from './use-folder-suggestions';
import { useFolderTicks } from './use-folder-ticks';

/** The folder window: where the person is, what is listed there and what is picked. */
export function useFolderPicker(pending: PickRequest) {
  const active = useSyncExternalStore(subscribeActiveDaemon, getActiveDaemon);
  const workerId = pending.workerId ?? active.id;
  const [text, type] = useState('');
  const [browsing, setBrowsing] = useState(false);
  const wanted = isPath(text) ? '' : text.trim();
  const found = useFolderSuggestions(workerId, browsing ? '' : wanted);
  const tree = usePickerTree(useDaemonPort(), pending);
  const { rootPath, rootError, selectedPath } = tree;
  const home = useHomeFolder(workerId);
  const ticks = useFolderTicks(pending, workerId);
  const atHome = rootPath === HOME_PATH;
  const atStart = atHome && !browsing && found.paths.length > 0;
  const folder = selectedPath ?? rootPath;

  function open(path: string) {
    ticks.navigate();
    type('');
    setBrowsing(true);
    tree.navigate(path === home ? HOME_PATH : path);
  }
  function back() {
    if (atStart || rootPath === '/') return;
    if (!atHome) open(folderParent(folder));
    else setBrowsing(false);
  }

  // The home folder the window starts in never counts as picked.
  const opened = atHome || tree.loading || rootError || pending.existing?.includes(folder) ? null : selectedPath;
  const target = isPath(text) ? null : (ticks.picked[0] ?? (ticks.changed ? null : opened));

  return {
    workerId,
    text,
    type,
    home,
    folder,
    atStart,
    open,
    back,
    target,
    picked: ticks.picked,
    choose: ticks.choose,
    multiple: !!pending.onMultiple,
    groups: isPath(text) ? [] : atStart ? found.groups : inFolder(tree.tree.rootPaths, wanted),
    loading: atStart ? found.loading : tree.loading,
    error: atStart ? null : rootError,
    retry: () => tree.navigate(rootPath),
    ...useAnswer(pending, workerId, active.id, ticks),
  };
}

function inFolder(paths: readonly string[], text: string): FolderGroup[] {
  const items = paths.filter((path) => folderName(path).toLowerCase().includes(text.toLowerCase()));
  return items.length ? [{ items: items.map((path) => ({ path })) }] : [];
}

function useAnswer(
  pending: PickRequest,
  workerId: string,
  openedOn: string,
  { picked, clear }: ReturnType<typeof useFolderTicks>,
) {
  const resolve = useDirectoryPicker((s) => s.resolve);
  const addRecent = useRecentDirectories((s) => s.addRecent);
  function confirm(path: string) {
    if (getActiveDaemon().id !== openedOn) return;
    clear();
    const several = !!pending.onMultiple && picked.length > 1;
    for (const added of several ? picked : [path]) addRecent(added, workerId);
    if (several) pending.onMultiple?.(picked);
    resolve(several ? null : path);
  }
  function cancel() {
    clear();
    resolve(null);
  }
  return { confirm, cancel, dismiss: () => resolve(null) };
}
