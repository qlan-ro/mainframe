import { StateRow } from '@/features/shared/StateRow';
import { FolderList } from './directory-picker/FolderList';
import { useFolderSuggestions } from './directory-picker/use-folder-suggestions';
import { useFolderTicks } from './directory-picker/use-folder-ticks';
import { workerLabel } from '../projects/placement/worker-client';
import type { PickRequest } from './use-directory-picker';
import { FadeLabel } from '@/components/ui/fade-label';
import { useState, useSyncExternalStore } from 'react';
import { getActiveDaemon, subscribeActiveDaemon } from '@/lib/daemon/active-daemon';
import { useDirectoryPicker } from '@/features/files/use-directory-picker';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { useRecentDirectories } from '@/store/recent-directories';
import { usePickerTree, HOME_PATH } from '@/components/overlays/directory-picker/use-picker-tree';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { FlatTreeView } from './directory-picker/PickerTree';
import { cn } from '@/lib/utils';
import { PathCrumbInput } from './directory-picker/PathCrumbInput';
import { RecentDirs } from './directory-picker/RecentDirs';

export function DirectoryPickerModal() {
  const pending = useDirectoryPicker((s) => s.pending);
  const serial = useDirectoryPicker((s) => s.serial);
  return pending ? <Picker key={serial} pending={pending} /> : null;
}

function Picker({ pending }: { pending: PickRequest }) {
  const resolve = useDirectoryPicker((s) => s.resolve);
  const port = useDaemonPort();

  const active = useSyncExternalStore(subscribeActiveDaemon, getActiveDaemon);
  const workerId = pending.workerId ?? active.id;
  const [search, setSearch] = useState('');
  const [browse, setBrowse] = useState(false);
  const { paths, matches, loading: searching } = useFolderSuggestions(workerId, search, pending.mode === 'directory');
  const addRecent = useRecentDirectories((s) => s.addRecent);

  const { tree, rootPath, selectedPath, selectedType, rootError, loading, navigate, toggle, retry, select } =
    usePickerTree(port, pending);

  const isDirectoryMode = pending.mode !== 'file';
  const ticks = useFolderTicks(pending, workerId);
  const { picked, choose } = ticks;
  const multiple = !!pending.onMultiple;
  function open(path: string) {
    ticks.navigate();
    setBrowse(true);
    navigate(path);
  }
  const currentFolder = isDirectoryMode && rootPath.startsWith('/') && !loading && !rootError ? rootPath : null;
  const single =
    selectedPath === null
      ? currentFolder
      : selectedType === (isDirectoryMode ? 'directory' : 'file')
        ? selectedPath
        : null;

  const candidate = rootPath === HOME_PATH ? null : single;
  const target = isDirectoryMode
    ? (picked[0] ?? (ticks.changed || pending.existing?.includes(candidate ?? '') ? null : candidate))
    : single;
  function confirm(path: string) {
    if (getActiveDaemon().id !== active.id) return;
    ticks.clear();
    if (multiple && picked.length > 1) {
      for (const folder of picked) addRecent(folder, workerId);
      pending.onMultiple?.(picked);
      resolve(null);
      return;
    }
    if (isDirectoryMode) addRecent(path, workerId);
    resolve(path);
  }

  function cancel() {
    ticks.clear();
    resolve(null);
  }

  const opened = isDirectoryMode && rootPath === HOME_PATH ? '' : (selectedPath ?? rootPath);
  const shownPath = isDirectoryMode ? (picked[picked.length - 1] ?? opened) : opened;
  const showRecent = isDirectoryMode && rootPath === HOME_PATH && !browse && paths.length > 0;

  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o) resolve(null);
      }}
    >
      <DialogContent
        data-testid="directory-picker"
        className="flex max-h-[70vh] flex-col gap-0 p-0"
        showCloseButton={false}
      >
        <DialogHeader className="shrink-0 border-b px-4 py-3">
          <DialogTitle fade>
            {isDirectoryMode
              ? `Add folder on ${workerId === 'local' ? 'this Mac' : workerLabel(workerId)}`
              : 'Select file'}
          </DialogTitle>
        </DialogHeader>

        <PathCrumbInput value={rootPath} onNavigate={open} />

        <div className="min-h-0 h-72 overflow-y-auto">
          {showRecent && (
            <RecentDirs
              paths={matches}
              loading={searching}
              query={search}
              filter={setSearch}
              navigate={open}
              picked={picked}
              existing={pending.existing}
              onPick={multiple ? choose : confirm}
            />
          )}
          {!showRecent && rootError && (
            <div data-testid="directory-picker-error" className="px-4 py-2">
              <StateRow
                state="failed"
                message="Couldn’t open this folder"
                reason={rootError}
                onRetry={() => navigate(rootPath)}
                testId="directory-picker-retry"
              />
            </div>
          )}
          {!showRecent && !rootError && loading && (
            <div data-testid="directory-picker-loading" className="px-4 py-2">
              <StateRow
                state="loading"
                onRetry={() => navigate(rootPath)}
                testId="directory-picker-retry"
                message="Loading folders…"
              />
            </div>
          )}
          {!isDirectoryMode && !rootError && !loading && tree.rootPaths.length === 0 && (
            <div data-testid="directory-picker-empty" className="px-4 py-2">
              <StateRow state="empty" message="This folder is empty" />
            </div>
          )}
          {isDirectoryMode && !showRecent && (
            <FolderList
              key={rootPath}
              loading={loading || !!rootError}
              paths={tree.rootPaths}
              root={rootPath}
              picked={picked}
              existing={pending.existing}
              choose={choose}
              navigate={open}
            />
          )}
          {!isDirectoryMode && tree.rootPaths.length > 0 && (
            <FlatTreeView
              tree={tree}
              selectedPath={selectedPath}
              emptyLabel="Empty"
              onSelect={select}
              onToggle={toggle}
              onRetry={retry}
            />
          )}
        </div>

        <DialogFooter className="shrink-0 flex-row items-center justify-between border-t px-4 py-3 sm:justify-between">
          <FadeLabel
            fadeStart
            data-testid="directory-picker-selected-path"
            className={cn('max-w-64 text-xs text-muted-foreground', shownPath && 'font-mono')}
          >
            {shownPath || 'No folder picked yet'}
          </FadeLabel>
          <div className="flex shrink-0 items-center gap-2">
            <Button variant="outline" data-testid="directory-picker-cancel" onClick={cancel}>
              Cancel
            </Button>
            <Button
              data-testid="directory-picker-confirm"
              disabledReason={target ? undefined : isDirectoryMode ? 'Choose a folder first' : 'Choose a file first'}
              onClick={() => target && confirm(target)}
            >
              {isDirectoryMode ? (picked.length > 1 ? `Add ${picked.length} folders` : 'Add folder') : 'Select'}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
