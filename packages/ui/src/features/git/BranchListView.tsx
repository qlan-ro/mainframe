/**
 * BranchListView — the branch menu's body: search field + Fetch, global quick
 * actions (New branch, Update all, Push), and the grouped BranchList. Renders
 * inside BranchPopover's DropdownMenuContent.
 */
import { ArrowUp, Loader2, Plus, RefreshCw, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { BranchInfo } from '@qlan-ro/mainframe-types';
import type { BranchRowActions } from './BranchSubmenu';
import { BranchList } from './BranchList';

export interface BranchListViewActions {
  handleFetch: () => Promise<boolean>;
  handleUpdateAll: () => Promise<boolean>;
  handlePush: (branch: string) => Promise<boolean>;
}

export interface BranchListViewProps {
  local: BranchInfo[];
  remote: string[];
  worktrees: string[];
  currentBranch: string;
  search: string;
  onSearch: (v: string) => void;
  onNewBranch: () => void;
  actions: BranchListViewActions;
  rowActions: BranchRowActions;
  busy: boolean;
  busyAction: string | null;
}

function focusFirstItem(event: React.KeyboardEvent<HTMLElement>) {
  event.preventDefault();
  const menu = event.currentTarget.closest('[role=menu]');
  menu?.querySelector<HTMLElement>('[role=menuitem]:not([data-disabled])')?.focus();
}

export function BranchListView({
  local,
  remote,
  worktrees,
  currentBranch,
  search,
  onSearch,
  onNewBranch,
  actions,
  rowActions,
  busy,
  busyAction,
}: BranchListViewProps) {
  return (
    <>
      {/* Search + Fetch. Keystrokes stay in the input — without stopPropagation
          the menu's typeahead would eat them as item navigation. Escape passes
          through so the menu still closes, and Down moves on to the items. */}
      <div
        className="flex items-center gap-1.5 p-1 pb-1.5"
        onKeyDown={(e) => {
          if (e.key === 'Escape') return;
          e.stopPropagation();
          if (e.key === 'ArrowDown') focusFirstItem(e);
        }}
      >
        <InputGroup className="h-8 flex-1">
          <InputGroupAddon>
            <Search className="size-3.5" />
          </InputGroupAddon>
          <InputGroupInput
            data-testid="git-branch-search"
            data-noring
            autoFocus
            value={search}
            onChange={(e) => onSearch(e.target.value)}
            placeholder="Search branches..."
            className="h-full text-sm"
          />
        </InputGroup>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              data-testid="git-fetch"
              variant="outline"
              size="icon-sm"
              onClick={() => void actions.handleFetch()}
              disabled={busy}
              aria-label="Fetch"
              className="text-muted-foreground"
            >
              <RefreshCw className={busyAction === 'fetch' ? 'size-3.5 animate-spin' : 'size-3.5'} />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">Fetch from all remotes</TooltipContent>
        </Tooltip>
      </div>

      {/* Quick actions. Update all / Push keep the menu open (preventDefault)
          so their busy spinners stay visible; New branch closes it and opens
          the dialog. */}
      <DropdownMenuItem data-testid="git-new-branch" onSelect={onNewBranch}>
        <Plus className="size-3.5 text-accent-ink" />
        <span className="min-w-0 flex-1 truncate">{search ? `Create branch "${search}"` : 'New branch…'}</span>
      </DropdownMenuItem>
      <DropdownMenuItem
        data-testid="git-update-all"
        disabled={busy}
        onSelect={(e) => {
          e.preventDefault();
          void actions.handleUpdateAll();
        }}
      >
        {busyAction === 'updateAll' ? (
          <Loader2 className="size-3.5 animate-spin" />
        ) : (
          <RefreshCw className="size-3.5" />
        )}
        <span className="min-w-0 flex-1 truncate">Update all</span>
      </DropdownMenuItem>
      <DropdownMenuItem
        data-testid="git-push-current"
        disabled={busy}
        onSelect={(e) => {
          e.preventDefault();
          void actions.handlePush(currentBranch);
        }}
      >
        <ArrowUp className="size-3.5" />
        <span className="min-w-0 flex-1 truncate">Push</span>
      </DropdownMenuItem>
      <DropdownMenuSeparator />

      {/* Branch list */}
      <BranchList
        local={local}
        remote={remote}
        worktrees={worktrees}
        currentBranch={currentBranch}
        search={search}
        actions={rowActions}
      />
    </>
  );
}
