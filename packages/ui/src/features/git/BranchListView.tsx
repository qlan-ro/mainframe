import { FadeLabel } from '@/components/ui/fade-label';
import { Plus } from 'lucide-react';
import { DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu';
import { MenuSearchField, MenuSearchInput } from '@/components/ui/menu-search';
import { BranchList, type BranchListProps } from './BranchList';
import type { PushRejection } from './use-branch-actions';
import { SyncRow } from './SyncRow';

interface BranchListViewProps extends BranchListProps {
  onSearch: (v: string) => void;
  onNewBranch: () => void;
  rejection?: PushRejection;
  checking: boolean;
  failed: boolean;
  retry: () => void;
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
    const exact = rows.find((row) => row.dataset.branch === event.currentTarget.value.trim());
    (exact ?? rows[0] ?? menu?.querySelector<HTMLElement>('[data-create-branch]'))?.click();
  }
}

export function BranchListView({
  onSearch,
  onNewBranch,
  checking,
  failed,
  retry,
  rejection,
  ...list
}: BranchListViewProps) {
  const { currentBranch, local, search, actions } = list;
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
        <FadeLabel className="flex-1">{search ? `Create branch “${search}”` : 'New branch…'}</FadeLabel>
      </DropdownMenuItem>
      <SyncRow
        rejection={rejection}
        branch={local.find((b) => b.name === currentBranch)}
        busy={actions.busy}
        checking={checking}
        failed={failed}
        retry={retry}
        onPull={actions.onPull}
        onPush={actions.onPush}
      />
      <DropdownMenuSeparator />
      <BranchList {...list} />
    </>
  );
}
