import { FieldMessage } from '@/components/ui/field-feedback';
import { StateRow } from '@/features/shared/StateRow';
import { FadeLabel } from '@/components/ui/fade-label';
import { useState } from 'react';
import { useBranchSelection } from './use-branch-selection';
import { FolderGit2, FolderPlus, Settings2 } from 'lucide-react';
import { Segmented } from '@/components/ui/segmented';
import { Command, CommandGroup, CommandItem, CommandList, CommandSeparator } from '@/components/ui/command';

import { MENU_DETAIL, MENU_ITEM, MENU_SEPARATOR } from '@/components/ui/menu-item';
import { MenuSearch } from '@/components/ui/menu-search';
import { cn } from '@/lib/utils';
import type { WorktreeEntry } from '@/lib/api/git';
import { listedBranches, matchesSearch, validateBranchName } from './branch-menu-list';
import { worktreeNames } from './draft-branch-labels';
import { DETACHED_WORKTREE_REASON, type DraftEnvironment } from './draft-environment';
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
      <FadeLabel>{title}</FadeLabel>
      <FadeLabel className={MENU_DETAIL}>{detail}</FadeLabel>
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
  onPickBranch: (name: string) => void;
  onLocal: () => void;
  onToggleNewWorktree: () => void;
  onToggleTemporary: () => void;
  onPickWorktree: (branch: string, path: string) => void;
  onManage: () => void;
  sessionAt: (path: string) => string | undefined;
  onCreateWorktree: (name: string) => void;
}

const branchValue = (name: string) => `branch:${name}`;

const createValue = (name: string) => `create:${name}`;

type Searched = DraftBranchMenuProps & {
  query: string;
  /** What was typed is a valid name that no branch or worktree has. */
  namesNewBranch: boolean;
};

function PlaceSwitch({ env, onLocal, onToggleNewWorktree, onToggleTemporary, canUseGit }: DraftBranchMenuProps) {
  const value = env.kind === 'new-worktree' ? 'worktree' : env.kind;
  const actions = { local: onLocal, worktree: onToggleNewWorktree, temporary: onToggleTemporary };
  return (
    <div
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.stopPropagation();
      }}
    >
      <Segmented
        label="Where to work"
        value={value}
        className="w-full"
        size="sm"
        options={[
          { id: 'local', label: 'Your folder', testId: 'composer-branch-local' },
          { id: 'worktree', label: 'Worktree', testId: 'composer-branch-new-worktree', disabled: !canUseGit },
          { id: 'temporary', label: 'Temporary', testId: 'composer-temporary-toggle' },
        ]}
        onChange={(next) => actions[next]()}
      />
    </div>
  );
}

function BranchDate({ time }: { time?: number | null }) {
  return time ? (
    <span className="text-xs text-muted-foreground">
      {new Date(time * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
    </span>
  ) : null;
}

function CreateRow({ data, env, query, namesNewBranch, onCreateWorktree }: Searched) {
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

export function BranchRows({
  all,
  creating,
  checked,
  onPickBranch,
  query,
  namesNewBranch,
  disabled,
}: {
  all: readonly import('@qlan-ro/mainframe-types').BranchInfo[];
  creating: boolean;
  checked?: string | null;
  onPickBranch: (branch: string) => void;
  query: string;
  namesNewBranch: boolean;
  disabled?: boolean;
}) {
  const names = listedBranches(all, query, checked ?? null);
  if (names.length === 0) {
    if (query === '' || namesNewBranch) return null;
    return <p className="py-3 text-center text-sm">No branch matches.</p>;
  }
  const heading = creating ? 'Start the new worktree from' : 'Switch your folder to a local branch';
  const more = query === '' ? all.length - names.length : 0;
  return (
    <CommandGroup heading={heading} className={GROUP}>
      {names.map((name) => (
        <CommandItem
          key={name}
          className={ITEM}
          value={branchValue(name)}
          disabled={disabled}
          data-testid={`composer-branch-option-${name}`}
          data-checked={name === checked}
          onSelect={() => onPickBranch(name)}
        >
          <FadeLabel className="flex-1">{name}</FadeLabel>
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

function WorktreeRows({ worktrees, env, onPickWorktree, query, sessionAt }: Searched) {
  const rows = worktrees
    .map((worktree) => ({ path: worktree.path, session: sessionAt(worktree.path), ...worktreeNames(worktree) }))
    .filter(({ label, path, session }) => matchesSearch(`${label}:${path}:${session ?? ''}`, query))
    .sort((a, b) => Number(b.name === query) - Number(a.name === query));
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
            <span className="flex min-w-0 flex-1 flex-col">
              {session && <FadeLabel>{session}</FadeLabel>}
              <FadeLabel tooltip={path} className="font-mono text-small/[20px] font-normal">
                {title}
              </FadeLabel>
              {name === null && <FadeLabel className={MENU_DETAIL}>{DETACHED_WORKTREE_REASON}</FadeLabel>}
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

function useSelectedRow({ data, checked, query, namesNewBranch, worktrees, env }: Searched) {
  const settled = data.branches != null || data.error != null;
  const exact = worktrees.find((tree) => worktreeNames(tree).name === query);
  const local = data.branches?.local ?? [];
  const [first] = listedBranches(local, '', checked ?? null);
  const initial = query ? local.find(({ name }) => name === query)?.name : first;
  let value = initial && env.kind !== 'worktree' ? branchValue(initial) : '';
  if (exact && (env.kind !== 'new-worktree' || !initial)) value = `worktree:${query}:${exact.path}`;
  if (namesNewBranch) value = createValue(query);
  return useBranchSelection(value, settled);
}

function searchRows(props: DraftBranchMenuProps, query: string) {
  const occupied = new Set(props.worktrees.map((tree) => worktreeNames(tree).name));
  const local = props.data.branches;
  const branches =
    local && props.env.kind !== 'new-worktree'
      ? { ...local, local: local.local.filter((row) => !occupied.has(row.name)) }
      : local;
  const name = query.trim();
  const namesNewBranch =
    name !== '' &&
    Boolean(local?.current) &&
    !validateBranchName(name) &&
    !occupied.has(name) &&
    !local!.local.some((branch) => branch.name === name);
  const exactTree = occupied.has(name) && props.env.kind !== 'new-worktree';
  const rows = { ...props, data: { ...props.data, branches }, query: name, namesNewBranch };
  return { rows, exactTree };
}

export function DraftBranchMenu(props: DraftBranchMenuProps) {
  const [query, setQuery] = useState('');
  const { rows, exactTree } = searchRows(props, query);
  const { branches, error } = rows.data;
  const temporary = props.env.kind === 'temporary';
  const { reset, ...selection } = useSelectedRow(rows);
  return (
    <Command shouldFilter={false} {...selection} className="rounded-none bg-transparent p-0">
      <PlaceSwitch {...props} />
      {temporary ? (
        <p className="px-2 py-3 text-sm text-muted-foreground">Uses your folder. The session is deleted when closed.</p>
      ) : (
        <MenuSearch
          data-testid="composer-branch-search"
          aria-label="Find a branch or name a new worktree"
          placeholder="Find a branch or name a new worktree"
          autoFocus
          value={query}
          onValueChange={(next) => {
            reset();
            setQuery(next);
          }}
        />
      )}
      <CommandList className="max-h-[calc(100vh-8rem)]">
        {props.env.kind === 'new-worktree' && !rows.query && (
          <FadeLabel data-testid="composer-worktree-suggestion" className="px-2 py-1 text-xs text-muted-foreground">
            New branch <span className="font-mono">{props.env.branchName}</span> from{' '}
            <span className="font-mono">{props.env.base}</span>
          </FadeLabel>
        )}
        <div className="px-2.5 empty:hidden">
          {error ? (
            <FieldMessage error={error} />
          ) : (
            branches == null && <StateRow state="loading" message="Loading the branches…" />
          )}
        </div>
        {!temporary && <CreateRow {...rows} />}
        {!temporary && exactTree && <WorktreeRows {...rows} />}
        {!temporary && branches && props.env.kind !== 'worktree' && (
          <BranchRows {...rows} all={branches.local} creating={props.env.kind === 'new-worktree'} />
        )}
        <CommandSeparator className={MENU_SEPARATOR} />
        {!temporary && !exactTree && <WorktreeRows {...rows} />}
        <CommandSeparator className={MENU_SEPARATOR} />
        <ManageRow {...rows} />
      </CommandList>
    </Command>
  );
}
