'use client';

/**
 * Working-folder picker for a new session in a named project with more than one
 * linked folder (#636). Defaults to the first linked folder and binds only an
 * exact registered folder on the active daemon.
 */
import { useEffect, useState } from 'react';
import { ChevronDown, Folder } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { getProjectFolders } from '@/lib/api/projects';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { patchDraftConfig, type DraftCfg } from '@/features/sessions/runtime/draft-config';
import { moveDraft } from '@/features/sessions/new-thread/move-draft';
import { useProjects } from '@/features/sessions/use-projects';

function segmentsOf(path: string): string[] {
  return path.split(/[\\/]/).filter(Boolean);
}

/** Last path segment, or `parent/name` when two linked folders share a name. */
export function folderLabel(path: string, all: readonly string[]): string {
  const parts = segmentsOf(path);
  const name = parts[parts.length - 1] ?? path;
  const duplicates = all.filter((other) => {
    const otherParts = segmentsOf(other);
    return (otherParts[otherParts.length - 1] ?? other) === name;
  }).length;
  if (duplicates > 1 && parts.length >= 2) return `${parts[parts.length - 2]}/${name}`;
  return name;
}

function useNamedProjectFolders(
  port: number,
  projectId: string,
  enabled: boolean,
  refreshKey: string,
): readonly string[] | null {
  const daemonId = getActiveDaemon().id;
  const key = JSON.stringify([daemonId, port, projectId]);
  const [state, setState] = useState<{ key: string; folders: readonly string[] }>();

  useEffect(() => {
    if (!enabled) return;
    let stale = false;
    void getProjectFolders(port, projectId).then(
      (folders) => {
        if (!stale && getActiveDaemon().id === daemonId) setState({ key, folders });
      },
      () => {
        if (!stale && getActiveDaemon().id === daemonId) setState({ key, folders: [] });
      },
    );
    return () => {
      stale = true;
    };
  }, [enabled, port, projectId, daemonId, key, refreshKey]);

  return enabled && state?.key === key ? state.folders : null;
}

function FolderMenu({
  folders,
  active,
  onSelect,
}: {
  folders: readonly string[];
  active: string;
  onSelect: (folder: string) => void;
}) {
  return (
    <DropdownMenuContent data-testid="composer-folder-menu" align="start" sideOffset={6} className="w-72">
      <DropdownMenuLabel className="text-muted-foreground">Working folder</DropdownMenuLabel>
      <DropdownMenuRadioGroup value={active} onValueChange={onSelect}>
        {folders.map((folder, index) => (
          <DropdownMenuRadioItem
            key={folder}
            value={folder}
            data-testid={`composer-folder-option-${index}`}
            data-folder={folder}
          >
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate">{folderLabel(folder, folders)}</span>
              <span className="truncate font-mono text-caption text-muted-foreground" title={folder}>
                {folder}
              </span>
            </span>
          </DropdownMenuRadioItem>
        ))}
      </DropdownMenuRadioGroup>
    </DropdownMenuContent>
  );
}

export function DraftFolderPicker({
  localId,
  projectId,
  draft,
}: {
  localId: string;
  projectId: string;
  draft: DraftCfg;
}) {
  const port = useDaemonPort();
  const { projects } = useProjects();
  const [open, setOpen] = useState(false);
  const project = projects.find((candidate) => candidate.id === projectId);
  const isNamed = project?.kind === 'named';
  const refreshKey = `${project?.path ?? ''}:${open ? 'open' : 'closed'}`;
  const folders = useNamedProjectFolders(port, projectId, isNamed, refreshKey);

  useEffect(() => {
    if (folders != null && draft.boundProjectPath !== undefined && !folders.includes(draft.boundProjectPath)) {
      patchDraftConfig(localId, {
        boundProjectPath: undefined,
        worktreePath: undefined,
        branchName: undefined,
        pendingWorktree: undefined,
      });
    }
  }, [folders, draft.boundProjectPath, localId]);

  if (!isNamed || folders == null || folders.length <= 1) return null;

  const active =
    draft.boundProjectPath !== undefined && folders.includes(draft.boundProjectPath)
      ? draft.boundProjectPath
      : folders[0]!;
  const activeLabel = folderLabel(active, folders);

  const choose = (folder: string) => {
    if (folder === active && draft.worktreePath == null && draft.pendingWorktree == null) return;
    const patch: Partial<DraftCfg> = {
      boundProjectPath: folder,
      worktreePath: undefined,
      branchName: undefined,
      pendingWorktree: undefined,
    };
    moveDraft(localId, draft, { ...draft, ...patch }, () => patchDraftConfig(localId, patch));
  };

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          data-testid="composer-folder-picker"
          aria-label={`Working folder: ${activeLabel}`}
          className="inline-flex h-7 min-w-0 items-center gap-1.5 rounded-lg px-2 text-body text-ink-secondary hover:bg-sidebar-accent focus-visible:focus-line"
        >
          <Folder className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          <span className="min-w-0 truncate" title={active}>
            {activeLabel}
          </span>
          <ChevronDown className="size-3 shrink-0 text-muted-foreground" aria-hidden />
        </button>
      </DropdownMenuTrigger>
      <FolderMenu folders={folders} active={active} onSelect={choose} />
    </DropdownMenu>
  );
}
