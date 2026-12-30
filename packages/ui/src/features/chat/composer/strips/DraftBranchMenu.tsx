import { StateRow } from '@/features/shared/StateRow';
import { FadeLabel } from '@/components/ui/fade-label';
import { useState } from 'react';
import { useBranchSelection } from './use-branch-selection';
import { Settings2 } from 'lucide-react';
import { Segmented } from '@/components/ui/segmented';
import { Command, CommandGroup, CommandItem, CommandList } from '@/components/ui/command';

import { MENU_DETAIL } from '@/components/ui/menu-item';
import { MenuSearch, MenuStrip } from '@/components/ui/menu-search';
import { cn } from '@/lib/utils';
import { listedBranches, matchesSearch, validateBranchName } from './branch-menu-list';
import { worktreeNames } from './draft-branch-labels';
import {
  Age,
  branchValue,
  CreateRow,
  createValue,
  GROUP,
  MENU_GROUPS,
  ITEM,
  PLAIN_ITEM,
  SuggestionRow,
  TwoLine,
  WorktreeRows,
  type DraftBranchMenuProps,
  type Searched,
} from './draft-branch-rows';

function PlaceSwitch({ env, onLocal, onToggleNewWorktree, onToggleTemporary, canUseGit }: DraftBranchMenuProps) {
  const value = env.kind === 'new-worktree' ? 'worktree' : env.kind;
  const actions = { local: onLocal, worktree: onToggleNewWorktree, temporary: onToggleTemporary };
  return (
    <MenuStrip
      className="px-2"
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
    </MenuStrip>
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
          className={cn(ITEM, PLAIN_ITEM)}
          value={branchValue(name)}
          disabled={disabled}
          data-testid={`composer-branch-option-${name}`}
          data-checked={name === checked}
          onSelect={() => onPickBranch(name)}
        >
          <FadeLabel className="flex-1">{name}</FadeLabel>
          {name !== checked && <Age at={(all.find((branch) => branch.name === name)?.lastCommitAt ?? 0) * 1000} />}
        </CommandItem>
      ))}
      {more > 0 && (
        <p data-testid="composer-branch-more" className={cn(MENU_DETAIL, 'py-1 pr-2 pl-8.5')}>
          {more} more. Search to find {more === 1 ? 'it' : 'them'}.
        </p>
      )}
    </CommandGroup>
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
  if (env.kind === 'new-worktree' && !query) value = createValue(env.branchName);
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
  const { branches, error, retry } = rows.data;
  const temporary = props.env.kind === 'temporary';
  const withContents = props.env.kind === 'new-worktree' && query === '';
  const { reset, ...selection } = useSelectedRow(rows);
  return (
    <Command shouldFilter={false} {...selection} className="rounded-none! bg-transparent p-0">
      <PlaceSwitch {...props} />
      <div className="flex min-h-0 flex-col gap-2.5 p-1.5">
        {temporary ? (
          <p className="px-2 pt-1.5 text-body text-muted-foreground">
            Uses your folder. The session is deleted when closed.
          </p>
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
        <CommandList
          className={cn(
            MENU_GROUPS,
            'max-h-[calc(var(--radix-popover-content-available-height,100vh)-5.75rem)]',
            withContents && 'max-h-[calc(var(--radix-popover-content-available-height,100vh)-12.75rem)]',
          )}
        >
          <div className="px-2 empty:hidden">
            {error ? (
              <StateRow
                state="failed"
                message="Couldn’t load the branches"
                reason={error}
                onRetry={retry}
                testId="composer-branch-retry"
              />
            ) : (
              branches == null && (
                <StateRow
                  state="loading"
                  message="Loading the branches…"
                  onRetry={retry}
                  testId="composer-branch-retry"
                />
              )
            )}
          </div>
          <SuggestionRow {...rows} />
          {!temporary && <CreateRow {...rows} />}
          {exactTree && <WorktreeRows {...rows} />}
          {!temporary && branches && props.env.kind !== 'worktree' && (
            <BranchRows {...rows} all={branches.local} creating={props.env.kind === 'new-worktree'} />
          )}
          {!exactTree && <WorktreeRows {...rows} />}
          <ManageRow {...rows} />
        </CommandList>
      </div>
      {withContents && props.contents}
    </Command>
  );
}
