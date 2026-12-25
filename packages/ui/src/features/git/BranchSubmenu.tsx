/**
 * BranchSubmenu — the per-branch action flyout, as a native DropdownMenu
 * SubContent: checkout/pull/push/merge/rebase/new-branch-from/rename/delete,
 * plus worktree affordances. Must render inside a DropdownMenuSub (BranchRow
 * owns the Sub + SubTrigger).
 */
import type { useBranchSessions } from './use-branch-sessions';
import { cn } from '@/lib/utils';
import { ArrowDown, ArrowUp, Check, GitBranch, Pencil, Plus, Trash2 } from 'lucide-react';
import { DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSubContent } from '@/components/ui/dropdown-menu';

/** Branch-level actions drilled from BranchPopover down to every row's flyout. */
export interface BranchRowActions {
  onCheckout: (branch: string) => void;
  onPull: (branch: string) => void;
  onPush: (branch: string) => void;
  onMerge: (branch: string) => void;
  onRebase: (branch: string) => void;
  onRename: (branch: string) => void;
  onDelete: (branch: string, isRemote?: boolean) => void;
  onNewBranchFrom: (branch: string) => void;
  onNewSession?: (worktreeDirName: string, branchName: string | undefined) => void;
  onDeleteWorktree?: (
    worktreeDirName: string,
    worktreePath: string | undefined,
    branchName: string | undefined,
  ) => void;
  sessions: ReturnType<typeof useBranchSessions>;
  busy: boolean;
}

export interface BranchSubmenuProps {
  openSession?: () => void;
  branch: string;
  isCurrent: boolean;
  isRemote?: boolean;
  /** The worktree directory this branch is checked out in, if any. */
  worktree?: string;
  /** That worktree's path, which the delete names. */
  worktreePath?: string;
  actions: BranchRowActions;
}

interface MenuItemDef {
  label: string;
  icon: React.ReactNode;
  testid: string;
  action: () => void;
  disabled?: boolean;
  /** Why a disabled action is unavailable. */
  reason?: string;
  destructive?: boolean;
}

type MenuEntry = MenuItemDef | { separator: true };

function truncateLabel(s: string, max: number): string {
  return s.length > max ? s.slice(0, max) + '...' : s;
}

function buildItems({ branch, isCurrent, isRemote, worktree, worktreePath, actions }: BranchSubmenuProps): MenuEntry[] {
  const { onCheckout, onPull, onPush, onMerge, onRebase, onRename, onDelete, onNewBranchFrom, busy } = actions;
  const label = truncateLabel(branch, 20);
  const isWorktree = worktree != null;

  if (isRemote) {
    return [
      {
        label: 'Checkout',
        icon: <Check />,
        testid: 'git-submenu-checkout',
        action: () => onCheckout(branch),
        disabled: busy,
      },
      {
        label: `New branch from '${label}'…`,
        icon: <GitBranch />,
        testid: 'git-submenu-new-branch-from',
        action: () => onNewBranchFrom(branch),
      },
      { separator: true },
      {
        label: 'Merge into current branch',
        icon: <ArrowDown />,
        testid: 'git-submenu-merge',
        action: () => onMerge(branch),
        disabled: busy,
      },
      {
        label: 'Rebase current onto this',
        icon: <ArrowUp />,
        testid: 'git-submenu-rebase',
        action: () => onRebase(branch),
        disabled: busy,
      },
      { separator: true },
      {
        label: 'Delete remote branch',
        icon: <Trash2 />,
        testid: 'git-submenu-delete',
        action: () => onDelete(branch, true),
        disabled: busy,
        destructive: true,
      },
    ];
  }

  const current = isCurrent ? 'This is the current branch' : undefined;
  const inWorktree = isWorktree ? `Checked out in worktree ${worktree}` : undefined;

  const items: MenuEntry[] = [
    {
      label: `New branch from '${label}'…`,
      icon: <GitBranch />,
      testid: 'git-submenu-new-branch-from',
      action: () => onNewBranchFrom(branch),
    },
    { separator: true },
    {
      label: 'Checkout',
      icon: <Check />,
      testid: 'git-submenu-checkout',
      action: () => onCheckout(branch),
      disabled: isCurrent || isWorktree || busy,
      reason: current ?? inWorktree,
    },
    {
      label: 'Pull',
      icon: <ArrowDown />,
      testid: 'git-submenu-pull',
      action: () => onPull(branch),
      disabled: isWorktree || busy,
      reason: inWorktree,
    },
    { label: 'Push', icon: <ArrowUp />, testid: 'git-submenu-push', action: () => onPush(branch), disabled: busy },
    { separator: true },
    {
      label: 'Merge into current branch',
      icon: <ArrowDown />,
      testid: 'git-submenu-merge',
      action: () => onMerge(branch),
      disabled: isCurrent || busy,
      reason: current,
    },
    {
      label: 'Rebase current onto this',
      icon: <ArrowUp />,
      testid: 'git-submenu-rebase',
      action: () => onRebase(branch),
      disabled: isCurrent || busy,
      reason: current,
    },
    { separator: true },
    {
      label: 'Rename…',
      icon: <Pencil />,
      testid: 'git-submenu-rename',
      action: () => onRename(branch),
      disabled: isWorktree || busy,
      reason: inWorktree,
    },
    {
      label: 'Delete branch',
      icon: <Trash2 />,
      testid: 'git-submenu-delete',
      action: () => onDelete(branch, false),
      disabled: isCurrent || isWorktree || busy,
      reason: current ?? inWorktree,
      destructive: true,
    },
  ];

  if (isWorktree) {
    items.push({ separator: true });
    if (actions.onNewSession) {
      items.unshift({
        label: 'New session in this worktree',
        icon: <Plus />,
        testid: 'git-submenu-new-session',
        action: () => actions.onNewSession!(worktree, branch),
      });
    }
    if (actions.onDeleteWorktree) {
      items.push({
        label: 'Delete worktree',
        icon: <Trash2 />,
        testid: 'git-submenu-delete-worktree',
        action: () => actions.onDeleteWorktree!(worktree, worktreePath, branch),
        destructive: true,
      });
    }
  }

  return items;
}

export function BranchSubmenu(props: BranchSubmenuProps) {
  const items = buildItems(props).filter(
    (item) =>
      !props.worktree ||
      'separator' in item ||
      !['checkout', 'pull', 'rename', 'delete'].includes(item.testid.slice('git-submenu-'.length)),
  );
  if (props.openSession)
    items.unshift({
      label: 'Open session',
      icon: <Check />,
      testid: 'git-submenu-open-session',
      action: props.openSession,
    });

  return (
    <DropdownMenuSubContent data-testid="git-submenu" className="min-w-[220px]">
      {items.map((item, idx) => {
        if ('separator' in item) return <DropdownMenuSeparator key={`sep-${idx}`} />;
        return (
          <DropdownMenuItem
            key={item.testid}
            data-testid={item.testid}
            variant={item.destructive ? 'destructive' : 'default'}
            disabled={item.disabled}
            onSelect={item.action}
            className={item.reason && 'data-disabled:opacity-100 data-disabled:*:[svg]:opacity-50'}
          >
            {item.icon}
            <span className="min-w-0 flex-1">
              <span className={cn('block truncate', item.reason && 'opacity-50')}>{item.label}</span>
              {item.reason && <span className="block text-meta font-normal text-muted-foreground">{item.reason}</span>}
            </span>
          </DropdownMenuItem>
        );
      })}
    </DropdownMenuSubContent>
  );
}
