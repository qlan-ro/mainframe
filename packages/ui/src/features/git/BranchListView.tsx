import { Loader2, Plus } from 'lucide-react';
import { DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu';
import { MenuSearchField, MenuSearchInput } from '@/components/ui/menu-search';
import type { BranchInfo } from '@qlan-ro/mainframe-types';
import { BranchList, type BranchListProps } from './BranchList';

interface BranchListViewProps extends BranchListProps {
  onSearch: (v: string) => void;
  onNewBranch: () => void;
  checking: boolean;
  failed: boolean;
  retry: () => void;
}

function syncAction(b: BranchInfo | undefined) {
  if (!b) return;
  if (!b.tracking) return { label: 'Push branch', pull: false };
  const count = b.behind || b.ahead || 0;
  if (!count) return;
  return { label: `${b.behind ? 'Pull' : 'Push'} ${count} commit${count === 1 ? '' : 's'}`, pull: !!b.behind };
}

function searchKey(event: React.KeyboardEvent<HTMLInputElement>) {
  if (event.key === 'Escape') return;
  event.stopPropagation();
  if (event.nativeEvent.isComposing) return;
  const menu = event.currentTarget.closest('[role=menu]');
  if (event.key === 'ArrowDown') {
    event.preventDefault();
    menu?.querySelector<HTMLElement>('[role=menuitem]:not([data-disabled])')?.focus();
  }
  if (event.key === 'Enter' && event.currentTarget.value.trim()) {
    event.preventDefault();
    const rows = [...(menu?.querySelectorAll<HTMLElement>('[data-branch]') ?? [])];
    const exact = rows.find((row) => row.title === event.currentTarget.value.trim());
    (exact ?? rows[0] ?? menu?.querySelector<HTMLElement>('[data-create-branch]'))?.click();
  }
}

export function BranchListView({ onSearch, onNewBranch, checking, failed, retry, ...list }: BranchListViewProps) {
  const { currentBranch, local, search, actions } = list;
  const sync = syncAction(local.find((b) => b.name === currentBranch));
  return (
    <>
      <MenuSearchField className="mx-1 my-1 w-auto">
        <MenuSearchInput
          data-testid="git-branch-search"
          autoFocus
          value={search}
          onKeyDown={searchKey}
          onChange={(e) => onSearch(e.target.value)}
          placeholder="Search branches…"
        />
      </MenuSearchField>
      <DropdownMenuItem data-create-branch data-testid="git-new-branch" onSelect={onNewBranch}>
        <Plus className="size-3.5 text-primary" />
        <span className="min-w-0 flex-1 truncate">{search ? `Create branch “${search}”` : 'New branch…'}</span>
      </DropdownMenuItem>
      <DropdownMenuItem
        data-testid="git-sync"
        disabled={actions.busy || checking || (!failed && !sync)}
        onSelect={(e) => {
          e.preventDefault();
          if (failed) retry();
          else if (sync?.pull) actions.onPull(currentBranch);
          else if (sync) actions.onPush(currentBranch);
        }}
      >
        {checking && <Loader2 className="size-3.5 animate-spin" />}
        {checking
          ? 'Checking for changes…'
          : failed
            ? 'Couldn’t check for changes. Retry'
            : (sync?.label ?? 'Up to date')}
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <BranchList {...list} />
    </>
  );
}
