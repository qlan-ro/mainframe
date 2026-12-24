/**
 * Daemon-backed directory/file picker.
 *
 * Browse/tree/selection logic is imported from the shared
 * `use-picker-tree.ts`; this file is only the dialog shell. Full-bleed on
 * purpose (`p-0 gap-0`): a scrolling tree wants edge-to-edge rows and its own
 * scroll region, not the stock form padding — the one deviation from the v2
 * dialog recipe here.
 */
import { useSyncExternalStore } from 'react';
import { getActiveDaemon, subscribeActiveDaemon } from '@/lib/daemon/active-daemon';
import { useDirectoryPicker } from '@/features/files/use-directory-picker';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { useRecentDirectories } from '@/store/recent-directories';
import { usePickerTree, HOME_PATH } from '@/components/overlays/directory-picker/use-picker-tree';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { FlatTreeView } from './directory-picker/PickerTree';
import { PathCrumbInput } from './directory-picker/PathCrumbInput';
import { RecentDirs } from './directory-picker/RecentDirs';

export function DirectoryPickerModal() {
  const pending = useDirectoryPicker((s) => s.pending);
  const resolve = useDirectoryPicker((s) => s.resolve);
  const port = useDaemonPort();

  const worker = useSyncExternalStore(subscribeActiveDaemon, getActiveDaemon);
  const recents = useRecentDirectories((s) => (worker.kind === 'local' ? s.paths : s.workers[worker.id])) ?? [];
  const addRecent = useRecentDirectories((s) => s.addRecent);

  const { tree, rootPath, selectedPath, selectedType, rootError, loading, navigate, toggle, select } = usePickerTree(
    port,
    pending,
  );

  const isDirectoryMode = pending?.mode !== 'file';
  const currentFolder = isDirectoryMode && rootPath.startsWith('/') && !loading && !rootError ? rootPath : null;
  const target =
    selectedPath === null
      ? currentFolder
      : selectedType === (isDirectoryMode ? 'directory' : 'file')
        ? selectedPath
        : null;

  function confirm(path: string) {
    if (getActiveDaemon().id !== worker.id) return;
    if (isDirectoryMode) addRecent(path, worker.id);
    resolve(path);
  }

  // A previously-picked directory is known-good — resolve it in one click.
  const showRecent = isDirectoryMode && rootPath === HOME_PATH && !loading && !rootError && recents.length > 0;

  return (
    <Dialog
      open={pending != null}
      onOpenChange={(o) => {
        if (!o) resolve(null);
      }}
    >
      <DialogContent
        data-testid="directory-picker"
        className="flex max-h-[70vh] flex-col gap-0 p-0"
        closeButtonClassName="top-1.5"
      >
        <DialogHeader className="shrink-0 border-b px-4 py-3 pr-12">
          <DialogTitle>{isDirectoryMode ? 'Select project directory' : 'Select file'}</DialogTitle>
        </DialogHeader>

        <PathCrumbInput value={rootPath} onNavigate={navigate} />

        <div className="min-h-72 flex-1 overflow-y-auto">
          {showRecent && <RecentDirs paths={recents} onPick={confirm} />}
          {rootError && (
            <p data-testid="directory-picker-error" className="px-4 py-4 text-xs text-fail">
              {rootError}
            </p>
          )}
          {!rootError && loading && (
            <p data-testid="directory-picker-loading" className="px-4 py-8 text-center text-muted-foreground">
              Loading…
            </p>
          )}
          {!rootError && !loading && tree.rootPaths.length === 0 && pending && (
            <p data-testid="directory-picker-empty" className="px-4 py-6 text-center text-xs text-muted-foreground">
              {isDirectoryMode ? 'No folders here.' : 'This folder is empty.'}
            </p>
          )}
          {tree.rootPaths.length > 0 && (
            <FlatTreeView
              tree={tree}
              selectedPath={selectedPath}
              emptyLabel={isDirectoryMode ? 'No folders here' : 'Empty'}
              onSelect={select}
              onToggle={toggle}
            />
          )}
        </div>

        <DialogFooter className="shrink-0 flex-row items-center justify-between border-t px-4 py-3 sm:justify-between">
          <span
            data-testid="directory-picker-selected-path"
            className="max-w-64 truncate font-mono text-xs text-muted-foreground"
          >
            {selectedPath ?? rootPath}
          </span>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" data-testid="directory-picker-cancel" onClick={() => resolve(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              data-testid="directory-picker-confirm"
              disabled={!target}
              onClick={() => target && confirm(target)}
            >
              Select
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
