/**
 * Daemon-backed directory/file picker.
 *
 * Browse/tree/selection logic is imported from the shared
 * `use-picker-tree.ts`; this file is only the dialog shell. Full-bleed on
 * purpose (`p-0 gap-0`): a scrolling tree wants edge-to-edge rows and its own
 * scroll region, not the stock form padding — the one deviation from the v2
 * dialog recipe here.
 */
import { FolderList } from './directory-picker/FolderList';
import { useProjectsStore } from '@/store/projects';
import { useState, useSyncExternalStore } from 'react';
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
  const projects = useProjectsStore((s) => s.projects);
  const [selection, setSelection] = useState<{ request: typeof pending; paths: string[] }>();
  const picked = selection?.request === pending ? selection.paths : [];
  const multiple = !!pending?.onMultiple;
  function choose(path: string) {
    if (pending?.existing?.includes(path)) return;
    const paths = picked.includes(path) ? picked.filter((p) => p !== path) : multiple ? [...picked, path] : [path];
    setSelection({ request: pending, paths });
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
    ? (picked[0] ?? (selection?.request === pending || pending?.existing?.includes(candidate ?? '') ? null : candidate))
    : single;
  function confirm(path: string) {
    if (getActiveDaemon().id !== worker.id) return;
    if (multiple && picked.length > 1) {
      for (const folder of picked) addRecent(folder, worker.id);
      pending?.onMultiple?.(picked);
      resolve(null);
      return;
    }
    if (isDirectoryMode) addRecent(path, worker.id);
    resolve(path);
  }

  const suggestions = [...new Set([...recents, ...projects.map((p) => p.path).filter(Boolean)])];
  const showRecent = isDirectoryMode && rootPath === HOME_PATH && !loading && !rootError && suggestions.length > 0;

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
          <DialogTitle>
            {isDirectoryMode ? `Add folder on ${worker.kind === 'local' ? 'this Mac' : worker.label}` : 'Select file'}
          </DialogTitle>
        </DialogHeader>

        <PathCrumbInput
          value={rootPath}
          onNavigate={(path) => {
            setSelection(undefined);
            navigate(path);
          }}
        />

        <div className="min-h-72 flex-1 overflow-y-auto">
          {showRecent && (
            <RecentDirs
              paths={suggestions}
              picked={picked}
              existing={pending?.existing}
              onPick={multiple ? choose : confirm}
            />
          )}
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
          {isDirectoryMode && tree.rootPaths.length > 0 && (
            <FolderList
              key={rootPath}
              paths={tree.rootPaths}
              root={rootPath}
              picked={picked}
              existing={pending?.existing}
              choose={choose}
              navigate={(path) => {
                if (!multiple) setSelection(undefined);
                navigate(path);
              }}
            />
          )}
          {!isDirectoryMode && tree.rootPaths.length > 0 && (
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
            dir="rtl"
            className="max-w-64 truncate font-mono text-xs text-muted-foreground"
          >
            <bdi dir="ltr">
              {isDirectoryMode
                ? (picked[picked.length - 1] ?? (rootPath === '~' ? '' : (selectedPath ?? rootPath)))
                : (selectedPath ?? rootPath)}
            </bdi>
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
              {isDirectoryMode ? (picked.length > 1 ? `Add ${picked.length} folders` : 'Add folder') : 'Select'}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
