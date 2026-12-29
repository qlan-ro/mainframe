'use client';

/**
 * Working-folder picker for a new session in a named project with more than one
 * linked folder (#636). Defaults to the first linked folder and binds only an
 * exact registered folder on the active daemon. Additional folders stay
 * unselected until picked (J40).
 */
import { FadeLabel } from '@/components/ui/fade-label';
import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Folder } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { getProjectFolders } from '@/lib/api/projects';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { patchDraftConfig, type DraftCfg } from '@/features/sessions/runtime/draft-config';
import { abandonCreateForLocal } from '@/features/sessions/runtime/new-thread-coordinator';
import { moveDraft } from '@/features/sessions/new-thread/move-draft';
import { useProjects } from '@/features/sessions/use-projects';

const RETRY_MS = 5000;

const listOrNone = (folders: string[]) => (folders.length ? folders : undefined);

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

/** `folders` is null until they are read. A failed read is tried again and leaves the folders read before it. */
export function useNamedProjectFolders(
  port: number,
  projectId: string,
  enabled: boolean,
  refreshKey: string,
): { folders: readonly string[] | null; failed: boolean; retry: () => void } {
  const daemonId = getActiveDaemon().id;
  const key = JSON.stringify([daemonId, port, projectId]);
  const [state, setState] = useState<{ key: string; folders: readonly string[] | null }>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let stale = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const read = () => {
      void getProjectFolders(port, projectId).then(
        (folders) => {
          if (!stale && getActiveDaemon().id === daemonId) setState({ key, folders });
        },
        (error: unknown) => {
          if (stale || getActiveDaemon().id !== daemonId) return;
          console.warn('[DraftFolderPicker] folder read failed', { projectId, error });
          setState((last) => (last?.key === key ? last : { key, folders: null }));
          retry = setTimeout(read, RETRY_MS);
        },
      );
    };
    read();
    return () => {
      stale = true;
      clearTimeout(retry);
    };
  }, [enabled, port, projectId, daemonId, key, refreshKey, attempt]);

  const own = enabled && state?.key === key ? state : undefined;
  return { folders: own?.folders ?? null, failed: own?.folders === null, retry: () => setAttempt((n) => n + 1) };
}

/** The session a failed first send left for its retry works in the folder before this change. */
function changeFolder(localId: string, patch: Partial<DraftCfg>): void {
  abandonCreateForLocal(localId);
  patchDraftConfig(localId, patch);
}

function FolderPath({ folder, folders }: { folder: string; folders: readonly string[] }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col">
      <FadeLabel>{folderLabel(folder, folders)}</FadeLabel>
      <FadeLabel className="font-mono text-caption text-muted-foreground">{folder}</FadeLabel>
    </span>
  );
}

function FolderMenu({
  folders,
  active,
  inputs,
  worktree,
  onSelect,
  onToggleInput,
}: {
  folders: readonly string[];
  active: string;
  inputs: readonly string[];
  worktree: 'new' | 'existing' | null;
  onSelect: (folder: string) => void;
  onToggleInput: (folder: string) => void;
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
            <FolderPath folder={folder} folders={folders} />
          </DropdownMenuRadioItem>
        ))}
      </DropdownMenuRadioGroup>
      <DropdownMenuSeparator />
      <DropdownMenuLabel className="text-muted-foreground">Additional folders</DropdownMenuLabel>
      {folders
        .filter((folder) => folder !== active)
        .map((folder) => (
          <DropdownMenuCheckboxItem
            key={folder}
            checked={inputs.includes(folder)}
            onCheckedChange={() => onToggleInput(folder)}
            onSelect={(event) => event.preventDefault()}
            data-testid="composer-input-folder-option"
            data-folder={folder}
          >
            <FolderPath folder={folder} folders={folders} />
          </DropdownMenuCheckboxItem>
        ))}
      {worktree && (
        <>
          <DropdownMenuSeparator />
          <p data-testid="composer-folder-worktree-note" className="px-2.5 py-1.5 text-small text-muted-foreground">
            Only {folderLabel(active, folders)} {worktree === 'new' ? 'gets' : 'uses'} a worktree. The others are used
            as they are now.
          </p>
        </>
      )}
    </DropdownMenuContent>
  );
}

function useFolderFallback(localId: string, draft: DraftCfg, folders: readonly string[] | null, path?: string) {
  const prior = useRef({ localId, project: draft.projectId, path });
  useEffect(() => {
    const previous = prior.current;
    prior.current = { localId, project: draft.projectId, path };
    const implicit =
      !draft.boundProjectPath &&
      path &&
      previous.path &&
      previous.path !== path &&
      previous.localId === localId &&
      previous.project === draft.projectId;
    if (implicit || (folders && draft.boundProjectPath !== undefined && !folders.includes(draft.boundProjectPath))) {
      const fallback = {
        boundProjectPath: undefined,
        inputFolders: undefined,
        worktreePath: undefined,
        branchName: undefined,
        pendingWorktree: undefined,
      };
      const from = implicit ? { ...draft, boundProjectPath: previous.path } : draft;
      const to = { ...draft, ...fallback, boundProjectPath: implicit ? path : (folders?.[0] ?? '') };
      moveDraft(localId, from, to, () => changeFolder(localId, fallback));
    } else if (folders && draft.inputFolders?.some((folder) => !folders.includes(folder))) {
      changeFolder(localId, { inputFolders: listOrNone(draft.inputFolders.filter((f) => folders.includes(f))) });
    }
  }, [folders, draft, localId, path]);
}

function folderActions(localId: string, draft: DraftCfg, active: string) {
  const inputs = draft.inputFolders ?? [];
  const apply = (patch: Partial<DraftCfg>) =>
    moveDraft(localId, draft, { ...draft, ...patch }, () => changeFolder(localId, patch));
  const choose = (folder: string) => {
    if (folder === active) return;
    // A worktree and its base branch belong to the repository of the folder before.
    const local = { worktreePath: undefined, branchName: undefined, pendingWorktree: undefined };
    apply({ ...local, boundProjectPath: folder, inputFolders: listOrNone(inputs.filter((f) => f !== folder)) });
  };
  const toggleInput = (folder: string) => {
    const next = inputs.includes(folder) ? inputs.filter((f) => f !== folder) : [...inputs, folder];
    apply({ boundProjectPath: active, inputFolders: listOrNone(next) });
  };
  return { choose, toggleInput };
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
  const { folders } = useNamedProjectFolders(port, projectId, isNamed, refreshKey);

  useFolderFallback(localId, draft, folders, project?.path);

  if (!isNamed || folders == null || folders.length <= 1) return null;
  const active =
    draft.boundProjectPath !== undefined && folders.includes(draft.boundProjectPath)
      ? draft.boundProjectPath
      : folders[0]!;
  const inputs = draft.inputFolders ?? [];
  const activeLabel = folderLabel(active, folders) + (inputs.length ? ` +${inputs.length}` : '');
  const extra =
    inputs.length === 1 ? ', 1 additional folder' : inputs.length ? `, ${inputs.length} additional folders` : '';

  const { choose, toggleInput } = folderActions(localId, draft, active);
  const worktree = draft.pendingWorktree ? 'new' : draft.worktreePath ? 'existing' : null;
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          data-testid="composer-folder-picker"
          aria-label={`Working folder: ${folderLabel(active, folders)}${extra}`}
          className="inline-flex h-7 min-w-0 items-center gap-1.5 rounded-lg px-2 text-body text-ink-secondary hover:bg-sidebar-accent focus-visible:focus-line"
        >
          <Folder className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          <FadeLabel tooltip={active}>{activeLabel}</FadeLabel>
          <ChevronDown className="size-3 shrink-0 text-muted-foreground" aria-hidden />
        </button>
      </DropdownMenuTrigger>
      <FolderMenu
        folders={folders}
        active={active}
        inputs={inputs}
        worktree={worktree}
        onSelect={choose}
        onToggleInput={toggleInput}
      />
    </DropdownMenu>
  );
}
