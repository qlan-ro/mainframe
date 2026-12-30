import type { ReactNode } from 'react';
import { FolderPlus } from 'lucide-react';
import { CommandGroup, CommandItem } from '@/components/ui/command';
import { FadeLabel } from '@/components/ui/fade-label';
import { MENU_DETAIL, MENU_ITEM } from '@/components/ui/menu-item';
import { Spinner } from '@/components/ui/spinner';
import { formatCompactTime } from '@/features/sessions/compact-time';
import type { WorktreeEntry } from '@/lib/api/git';
import { useNow } from '@/lib/use-now';
import { cn } from '@/lib/utils';
import { matchesSearch } from './branch-menu-list';
import { worktreeNames } from './draft-branch-labels';
import { DETACHED_WORKTREE_REASON, type DraftEnvironment } from './draft-environment';
import type { BranchRead } from './use-branch-data';
import type { FolderUse } from './use-folder-sessions';

export const GROUP =
  'p-0 **:[[cmdk-group-heading]]:pt-0 **:[[cmdk-group-heading]]:pr-2 **:[[cmdk-group-heading]]:pb-1 **:[[cmdk-group-heading]]:pl-8.5 **:[[cmdk-group-heading]]:text-meta/4 **:[[cmdk-group-heading]]:font-normal';

/** The groups of a small window, parted by space. */
export const MENU_GROUPS = '[&>[cmdk-list-sizer]]:flex [&>[cmdk-list-sizer]]:flex-col [&>[cmdk-list-sizer]]:gap-3';

/** The same row without an icon. Its name starts under the names of those that have one. */
export const PLAIN_ITEM = 'pl-8.5';

/** A command row that looks like a menu's. The check the row carries sits on its first line. */
export const ITEM = cn(
  MENU_ITEM,
  'min-w-0 px-2 py-1',
  'data-selected:bg-sidebar-accent data-selected:**:[svg]:text-muted-foreground [&>svg:last-child]:text-ink-secondary data-selected:[&>svg:last-child]:text-ink-secondary',
);

export function TwoLine({ title, detail }: { title: string; detail: string }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col py-0.5">
      <FadeLabel>{title}</FadeLabel>
      <FadeLabel className={MENU_DETAIL}>{detail}</FadeLabel>
    </span>
  );
}

export interface DraftBranchMenuProps {
  data: BranchRead;
  /** The project's worktrees besides the selected folder. */
  worktrees: readonly WorktreeEntry[];
  env: DraftEnvironment;
  /** The branch the session runs on, or its new worktree starts from. */
  checked: string | null | undefined;
  canUseGit: boolean;
  onPickBranch: (name: string) => void;
  onLocal: () => void;
  onToggleNewWorktree: () => void;
  onToggleTemporary: () => void;
  onPickWorktree: (branch: string, path: string) => void;
  onManage: () => void;
  lastUse: (path: string) => FolderUse;
  onCreateWorktree: (name: string) => void;
  /** What a new worktree gets besides its branch, under the list. */
  contents?: ReactNode;
}

export const branchValue = (name: string) => `branch:${name}`;

export const createValue = (name: string) => `create:${name}`;

export type Searched = DraftBranchMenuProps & {
  query: string;
  /** What was typed is a valid name that no branch or worktree has. */
  namesNewBranch: boolean;
};

export function Age({ at }: { at?: number | null }) {
  const now = useNow();
  return at ? (
    <span className="shrink-0 text-xs/5 text-muted-foreground tabular-nums">{formatCompactTime(at, now)}</span>
  ) : null;
}

export function CreateRow({ data, env, query, namesNewBranch, onCreateWorktree }: Searched) {
  if (!namesNewBranch) return null;
  return (
    <CommandItem
      className={ITEM}
      value={createValue(query)}
      data-testid="composer-branch-create"
      onSelect={() => onCreateWorktree(query)}
    >
      <FolderPlus />
      <TwoLine
        title={`New worktree on ${query}`}
        detail={`Starts from ${env.kind === 'new-worktree' ? env.base : data.branches?.current}`}
      />
    </CommandItem>
  );
}

/** The suggested name, for a new worktree nobody has named. */
export function SuggestionRow({ env, query, onCreateWorktree }: Searched) {
  if (env.kind !== 'new-worktree' || query) return null;
  return (
    <CommandItem
      className={ITEM}
      value={createValue(env.branchName)}
      data-testid="composer-worktree-suggestion"
      onSelect={() => onCreateWorktree(env.branchName)}
    >
      <FolderPlus />
      <TwoLine title="New worktree" detail={`New branch ${env.branchName}, from ${env.base}`} />
    </CommandItem>
  );
}

export function WorktreeRows({ worktrees, env, onPickWorktree, query, lastUse }: Searched) {
  if (env.kind === 'temporary' || (env.kind === 'local' && !query)) return null;
  const rows = worktrees
    .map((worktree) => ({ path: worktree.path, ...lastUse(worktree.path), ...worktreeNames(worktree) }))
    .filter(({ label, path, session }) => matchesSearch(`${label}:${path}:${session ?? ''}`, query))
    .sort((a, b) => Number(b.name === query) - Number(a.name === query));
  if (rows.length === 0) return null;
  return (
    <CommandGroup heading="Previous worktrees" className={GROUP}>
      {rows.map(({ path, name, label, title, session, updatedAt, working }) => (
        <CommandItem
          key={path}
          className={cn(ITEM, PLAIN_ITEM)}
          disabled={name === null}
          value={`worktree:${label}:${path}`}
          data-testid={`composer-branch-worktree-${label}`}
          data-checked={env.kind === 'worktree' && env.path === path}
          onSelect={() => name !== null && onPickWorktree(name, path)}
        >
          <span className="flex min-w-0 flex-1 flex-col">
            {session && <FadeLabel>{session}</FadeLabel>}
            <FadeLabel tooltip={path} className={cn(session && MENU_DETAIL)}>
              {title}
            </FadeLabel>
            {name === null && <FadeLabel className={MENU_DETAIL}>{DETACHED_WORKTREE_REASON}</FadeLabel>}
          </span>
          {working ? <Spinner aria-label="Working" className="size-3.5 text-live!" /> : <Age at={updatedAt} />}
        </CommandItem>
      ))}
    </CommandGroup>
  );
}
