import { FadeLabel } from '@/components/ui/fade-label';
import { BranchRows } from '../strips/DraftBranchMenu';
import type { BranchInfo } from '@qlan-ro/mainframe-types';
import { useState } from 'react';
import { useBranchSelection } from '../strips/use-branch-selection';
import { FolderPlus } from 'lucide-react';
import { Command, CommandGroup, CommandItem, CommandList } from '@/components/ui/command';
import { MenuSearch } from '@/components/ui/menu-search';
import { MENU_DETAIL } from '@/components/ui/menu-item';
import { cn } from '@/lib/utils';
import type { WorktreeEntry } from '@/lib/api/git';
import { GROUP, ITEM, MENU_GROUPS, PLAIN_ITEM } from '../strips/draft-branch-rows';
import { matchesSearch, validateBranchName } from '../strips/branch-menu-list';
import { worktreeNames } from '../strips/draft-branch-labels';
import { DETACHED_WORKTREE_REASON, suggestBranchName } from '../strips/draft-environment';

interface Props {
  branches: BranchInfo[];
  current: string;
  worktrees: WorktreeEntry[];
  disabled: boolean;
  onEnable: (base: string, branch: string) => void;
  onAttach: (tree: WorktreeEntry) => void;
}

function destinations({ branches, current, worktrees }: Props, query: string) {
  const matches = worktrees.filter(
    (tree) => matchesSearch(worktreeNames(tree).label, query) || matchesSearch(tree.path, query),
  );
  const exact = matches.find((tree) => worktreeNames(tree).name === query);
  if (exact) matches.unshift(...matches.splice(matches.indexOf(exact), 1));
  const name =
    query ||
    suggestBranchName(
      [...branches.map((b) => b.name), ...worktrees.map((tree) => worktreeNames(tree).name ?? '')],
      worktrees.map((tree) => tree.path),
    );
  let reason = validateBranchName(name);
  if (branches.some((b) => b.name === name)) reason = 'That branch already exists. Choose a new name.';
  const create = Boolean(current && !exact && !reason);
  const hint = exact || create ? null : (current && reason) || (!matches.length && 'No matching worktrees.');
  return { matches, name, create, hint, first: exact?.path ?? (create ? 'create' : '') };
}

function WorktreeOption({
  tree,
  disabled,
  onAttach,
}: {
  tree: WorktreeEntry;
  disabled: boolean;
  onAttach: Props['onAttach'];
}) {
  const { name, title } = worktreeNames(tree);
  return (
    <CommandItem
      value={tree.path}
      className={cn(ITEM, PLAIN_ITEM)}
      disabled={disabled || !name}
      data-testid={`composer-worktree-attach-${tree.path}`}
      onSelect={() => onAttach(tree)}
    >
      <span className="flex min-w-0 flex-1 flex-col">
        <FadeLabel tooltip={tree.path}>{title}</FadeLabel>
        <FadeLabel className={MENU_DETAIL}>{name ? tree.path : DETACHED_WORKTREE_REASON}</FadeLabel>
      </span>
    </CommandItem>
  );
}

function CreateWorktree({
  current,
  name,
  disabled,
  onEnable,
  query,
}: Pick<Props, 'current' | 'disabled' | 'onEnable'> & { name: string; query: string }) {
  return (
    <CommandItem
      className={ITEM}
      value="create"
      disabled={disabled}
      data-testid="composer-worktree-enable"
      onSelect={() => onEnable(current, name)}
    >
      <FolderPlus />
      <span className="flex min-w-0 flex-1 flex-col">
        <FadeLabel>{query.trim() ? `New worktree on ${name}` : 'New worktree'}</FadeLabel>
        <FadeLabel className={MENU_DETAIL}>
          {query.trim() ? `Starts from ${current}` : `New branch ${name}, from ${current}`}
        </FadeLabel>
      </span>
    </CommandItem>
  );
}

export function WorktreeMenu(props: Props) {
  const { current, disabled, onEnable, onAttach } = props;
  const [base, setBase] = useState(current);
  const [query, setQuery] = useState('');
  const { matches, name, create, hint, first } = destinations(props, query.trim());
  const { reset, ...selection } = useBranchSelection(first);
  const chooseBase = (branch: string) => {
    setBase(branch);
    if (props.branches.some((row) => row.name === query.trim()) || validateBranchName(query.trim())) setQuery('');
    reset();
  };
  const label = current ? 'Find a worktree or name a branch' : 'Find a worktree';
  return (
    <Command shouldFilter={false} {...selection} className="overflow-visible rounded-none! bg-transparent p-0">
      <MenuSearch
        data-testid="composer-worktree-branch-name"
        autoFocus
        aria-label={label}
        placeholder={label}
        disabled={disabled}
        value={query}
        onValueChange={(next) => {
          reset();
          setQuery(next);
        }}
      />
      <CommandList className={cn(MENU_GROUPS, 'mt-1.5')}>
        {hint && (
          <p className="px-2 text-xs text-muted-foreground" role="status">
            {hint}
          </p>
        )}
        {create && <CreateWorktree current={base} name={name} disabled={disabled} onEnable={onEnable} query={query} />}
        {current && (
          <BranchRows
            creating
            all={props.branches}
            checked={base}
            disabled={disabled}
            namesNewBranch={create || matches.length > 0}
            query={query.trim()}
            onPickBranch={chooseBase}
          />
        )}
        {matches.length > 0 && (
          <CommandGroup heading="Previous worktrees" className={GROUP}>
            {matches.map((tree) => (
              <WorktreeOption key={tree.path} tree={tree} disabled={disabled} onAttach={onAttach} />
            ))}
          </CommandGroup>
        )}
      </CommandList>
    </Command>
  );
}
