import { FadeLabel } from '@/components/ui/fade-label';
import { Plus } from 'lucide-react';
import { DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu';
import { MenuSearchField, MenuSearchInput } from '@/components/ui/menu-search';
import { BranchList, pickedBranch, type BranchListProps } from './BranchList';
import { PICKED } from './BranchRow';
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
    menu?.querySelector<HTMLElement>('[data-picked]')?.click();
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
  const { currentBranch, local, search, actions, remote } = list;
  const picked = pickedBranch(list);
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
      <DropdownMenuItem data-testid="git-new-branch" {...(search.trim() && !picked && PICKED)} onSelect={onNewBranch}>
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
        remotes={remote}
        onPull={actions.onPull}
        onPush={actions.onPush}
      />
      <DropdownMenuSeparator />
      <BranchList {...list} picked={picked} />
    </>
  );
}
