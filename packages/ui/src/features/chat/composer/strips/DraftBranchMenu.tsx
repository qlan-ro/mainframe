/**
 * The menu of a new session's branch picker: search, then "Work in a new
 * worktree" with its branch name, a few recent branches, "Temporary session" and
 * the project's worktrees.
 *
 * It filters its own rows. While searching, the branches lead, so Enter takes
 * the best match and not the worktree row above them.
 */
import { useState } from 'react';
import { FolderGit2, FolderPlus, Loader2, Settings2, Timer } from 'lucide-react';
import { Command, CommandGroup, CommandItem, CommandList, CommandSeparator } from '@/components/ui/command';

import { MENU_DETAIL, MENU_ITEM, MENU_SEPARATOR } from '@/components/ui/menu-item';
import { MenuSearch } from '@/components/ui/menu-search';
import { cn } from '@/lib/utils';
import type { WorktreeEntry } from '@/lib/api/git';
import { listedBranches, matchesSearch } from './branch-menu-list';
import { worktreeNames } from './draft-branch-labels';
import { DETACHED_WORKTREE_REASON, type DraftEnvironment } from './draft-environment';
import { validateBranchName } from '../config-toolbar/WorktreeNewForm';
import { NewBranchName } from './NewBranchName';
import type { BranchData } from './use-branch-data';

const GROUP =
  'p-0 **:[[cmdk-group-heading]]:px-2.5 **:[[cmdk-group-heading]]:pt-2 **:[[cmdk-group-heading]]:pb-[3px] **:[[cmdk-group-heading]]:text-caption/[1.45] **:[[cmdk-group-heading]]:font-semibold';

/** A command row that looks like a menu's. The check the row carries sits on its first line. */
const ITEM = cn(
  MENU_ITEM,
  'data-selected:bg-sidebar-accent data-selected:**:[svg]:text-muted-foreground [&>svg:last-child]:text-ink-secondary data-selected:[&>svg:last-child]:text-ink-secondary',
);

function TwoLine({ title, detail }: { title: string; detail: string }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col">
      <span className="truncate">{title}</span>
      <span className={cn(MENU_DETAIL, 'truncate')}>{detail}</span>
    </span>
  );
}

interface DraftBranchMenuProps {
  data: BranchData;
  /** The project's worktrees besides the selected folder. */
  worktrees: readonly WorktreeEntry[];
  env: DraftEnvironment;
  /** The branch the session runs on, or its new worktree starts from. */
  checked: string | null | undefined;
  canUseGit: boolean;
  suggested: () => string;
  onPickBranch: (name: string) => void;
  onToggleNewWorktree: () => void;
  onNameBranch: (name: string) => void;
  onToggleTemporary: () => void;
  onPickWorktree: (branch: string, path: string) => void;
  onManage: () => void;
  sessionAt: (path: string) => string | undefined;
  onCreateWorktree: (name: string) => void;
}

const NEW_WORKTREE = 'Work in a new worktree';
const branchValue = (name: string) => `branch:${name}`;

type Searched = DraftBranchMenuProps & { query: string };

function NewWorktreeRows({ data, env, canUseGit, suggested, onToggleNewWorktree, onNameBranch, query }: Searched) {
  if (!matchesSearch(NEW_WORKTREE, query)) return null;
  const on = env.kind === 'new-worktree';
  return (
    <CommandGroup className={GROUP}>
      <CommandItem
        className={ITEM}
        value={NEW_WORKTREE}
        data-testid="composer-branch-new-worktree"
        data-checked={on}
        disabled={!canUseGit && !on}
        onSelect={onToggleNewWorktree}
      >
        <FolderPlus className="text-muted-foreground" />
        <TwoLine title={NEW_WORKTREE} detail="Keeps your checkout untouched" />
      </CommandItem>
      {on && query === '' && (
        <NewBranchName
          name={env.branchName}
          suggested={data.branches ? suggested() : undefined}
          onChange={onNameBranch}
        />
      )}
    </CommandGroup>
  );
}

function BranchDate({ time }: { time?: number | null }) {
  return time ? (
    <span className="text-xs text-muted-foreground">
      {new Date(time * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
    </span>
  ) : null;
}

function BranchRows({ data, env, checked, onPickBranch, query, worktrees, onCreateWorktree }: Searched) {
  const all = data.branches?.local ?? [];
  const names = listedBranches(all, query, checked ?? null);
  if (names.length === 0) {
    if (query === '' || data.branches == null) return null;
    if (
      env.kind !== 'temporary' &&
      data.branches.current &&
      !validateBranchName(query) &&
      !worktrees.some((tree) => worktreeNames(tree).name === query)
    ) {
      return (
        <CommandItem className={ITEM} value={`create:${query}`} onSelect={() => onCreateWorktree(query)}>
          <FolderPlus />
          <TwoLine
            title={`New worktree on ${query}`}
            detail={`From ${env.kind === 'new-worktree' ? env.base : data.branches.current}`}
          />
        </CommandItem>
      );
    }
    return <p className="py-3 text-center text-sm">No branch matches.</p>;
  }
  const heading = env.kind === 'new-worktree' ? 'Start the new worktree from' : 'Switch your folder to a local branch';
  const more = query === '' ? all.length - names.length : 0;
  return (
    <CommandGroup heading={heading} className={GROUP}>
      {names.map((name) => (
        <CommandItem
          key={name}
          className={ITEM}
          value={branchValue(name)}
          data-testid={`composer-branch-option-${name}`}
          data-checked={name === checked}
          onSelect={() => onPickBranch(name)}
        >
          <span className="min-w-0 flex-1 truncate">{name}</span>
          <BranchDate time={all.find((branch) => branch.name === name)?.lastCommitAt} />
        </CommandItem>
      ))}
      {more > 0 && (
        <p data-testid="composer-branch-more" className={cn(MENU_DETAIL, 'px-2.5 py-1')}>
          {more} more. Search to find {more === 1 ? 'it' : 'them'}.
        </p>
      )}
    </CommandGroup>
  );
}

function TemporaryRow({ env, onToggleTemporary, query }: Searched) {
  const title = 'Temporary session';
  if (!matchesSearch(title, query)) return null;
  return (
    <CommandGroup className={GROUP}>
      <CommandItem
        className={ITEM}
        value={title}
        data-testid="composer-temporary-toggle"
        data-checked={env.kind === 'temporary'}
        onSelect={onToggleTemporary}
      >
        <Timer className="text-muted-foreground" />
        <TwoLine title={title} detail="Deleted when closed; no worktree" />
      </CommandItem>
    </CommandGroup>
  );
}

function WorktreeRows({ worktrees, env, onPickWorktree, query, sessionAt }: Searched) {
  const rows = worktrees
    .map((worktree) => ({ path: worktree.path, session: sessionAt(worktree.path), ...worktreeNames(worktree) }))
    .filter(({ label, path, session }) => matchesSearch(`${label}:${path}:${session ?? ''}`, query));
  if (rows.length === 0) return null;
  return (
    <>
      <CommandSeparator className={MENU_SEPARATOR} />
      <CommandGroup heading="Previous worktrees" className={GROUP}>
        {rows.map(({ path, name, label, title, session }) => (
          <CommandItem
            key={path}
            className={ITEM}
            disabled={name === null}
            value={`worktree:${label}:${path}`}
            data-testid={`composer-branch-worktree-${label}`}
            data-checked={env.kind === 'worktree' && env.path === path}
            onSelect={() => name !== null && onPickWorktree(name, path)}
          >
            <FolderGit2 className="text-muted-foreground" />
            <span className="flex min-w-0 flex-1 flex-col" title={path}>
              {session && <span className="truncate">{session}</span>}
              <span className="truncate font-mono text-small/[20px] font-normal">{title}</span>
              {name === null && <span className={cn(MENU_DETAIL, 'truncate')}>{DETACHED_WORKTREE_REASON}</span>}
            </span>
          </CommandItem>
        ))}
      </CommandGroup>
    </>
  );
}

function ManageRow({ canUseGit, onManage, query }: Searched) {
  if (!matchesSearch('Manage branches', query)) return null;
  return (
    <CommandGroup className={GROUP}>
      <CommandItem
        className={ITEM}
        value="Manage branches"
        data-testid="composer-branch-manage"
        disabled={!canUseGit}
        onSelect={onManage}
      >
        <Settings2 className="text-muted-foreground" />
        <TwoLine title="Manage branches…" detail="Fetch, push, create, rename and more" />
      </CommandItem>
    </CommandGroup>
  );
}

/**
 * The row the keyboard is on, the top one at first. While the branches load, the
 * rows that need them are off and cmdk would settle on a later one, so its
 * choices count only once they are in.
 */
function useSelectedRow({ data, checked }: DraftBranchMenuProps, query: string) {
  const [selected, setSelected] = useState<string>();
  const settled = data.branches != null || data.error != null;
  const [best] = query === '' ? [] : listedBranches(data.branches?.local ?? [], query, checked ?? null);
  return {
    value: selected ?? (best == null ? NEW_WORKTREE : branchValue(best)),
    onValueChange: (value: string) => {
      if (settled) setSelected(value);
    },
  };
}

export function DraftBranchMenu(props: DraftBranchMenuProps) {
  const [query, setQuery] = useState('');
  const occupied = new Set(props.worktrees.map((tree) => worktreeNames(tree).name));
  const local = props.data.branches;
  const branches =
    local && props.env.kind !== 'new-worktree'
      ? { ...local, local: local.local.filter((row) => !occupied.has(row.name)) }
      : local;
  const { error } = props.data;
  const searching = query.trim() !== '';
  const rows = { ...props, data: { ...props.data, branches }, query: query.trim() };
  const selection = useSelectedRow(rows, rows.query);
  return (
    <Command shouldFilter={false} {...selection} className="rounded-none bg-transparent p-0">
      <MenuSearch
        data-testid="composer-branch-search"
        placeholder="Find a branch or name a new worktree"
        autoFocus
        value={query}
        onValueChange={setQuery}
      />
      <CommandList className="max-h-[calc(100vh-8rem)]">
        {!searching && (
          <>
            <NewWorktreeRows {...rows} />
            <CommandSeparator className={MENU_SEPARATOR} />
          </>
        )}
        {branches == null && !error && (
          <div className="flex justify-center py-4">
            <Loader2 className="size-3.5 animate-spin text-muted-foreground motion-reduce:animate-none" />
          </div>
        )}
        {error && <p className="px-2 py-2 text-xs text-fail">{error}</p>}
        <BranchRows {...rows} />
        {searching && <NewWorktreeRows {...rows} />}
        <CommandSeparator className={MENU_SEPARATOR} />
        <TemporaryRow {...rows} />
        <WorktreeRows {...rows} />
        <CommandSeparator className={MENU_SEPARATOR} />
        <ManageRow {...rows} />
      </CommandList>
    </Command>
  );
}
