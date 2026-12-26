/**
 * BranchSubmenu — the per-branch action flyout, as a native DropdownMenu
 * SubContent: checkout/pull/push/merge/rebase/new-branch-from/rename/delete,
 * plus worktree affordances. Must render inside a DropdownMenuSub (BranchRow
 * owns the Sub + SubTrigger).
 */
import type { useBranchSessions } from './use-branch-sessions';
import { FadeLabel } from '@/components/ui/fade-label';
import { ArrowDown, ArrowUp, Check, GitBranch, MessageSquare, Pencil, Plus, Trash2 } from 'lucide-react';
import { DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSubContent } from '@/components/ui/dropdown-menu';

/** Branch-level actions drilled from BranchPopover down to every row's flyout. */
export interface BranchRowActions {
  onCheckout: (branch: string) => void;
  onPull: (branch: string) => void;
  onPush: (branch: string) => void;
  onMerge: (branch: string) => void;
  onRebase: (branch: string) => void;
  onRename: (branch: string) => void;
  onDelete: (branch: string, isRemote: boolean, anchor: HTMLElement) => void;
  onNewBranchFrom: (branch: string) => void;
  onNewSession?: (worktreePath: string, branchName: string) => void;
  onDeleteWorktree?: (
    worktreeDirName: string,
    worktreePath: string | undefined,
    branchName: string | undefined,
    anchor: HTMLElement,
  ) => void;
  sessions: ReturnType<typeof useBranchSessions>;
  busy: boolean;
}

export interface BranchSubmenuProps {
  /** Closes these actions and asks beside the branch. */
  ask: (question: (anchor: HTMLElement) => void) => void;
  openSession?: () => void;
  branch: string;
  isCurrent: boolean;
  isRemote?: boolean;
  /** The worktree directory this branch is checked out in, if any. */
  worktree?: string;
  /** That worktree's path. Worktrees can share a directory name. */
  worktreePath?: string;
  actions: BranchRowActions;
}

interface MenuItemDef {
  label: string;
  icon: React.ReactNode;
  testid: string;
  /** A destructive one gets the branch's row, to ask beside it. */
  action: (row: HTMLElement) => void;
  disabled?: boolean;
  /** Why a disabled action is unavailable. */
  reason?: string;
  destructive?: boolean;
  keepMenu?: boolean;
  localOnly?: boolean;
}

type MenuEntry = MenuItemDef | { separator: true };

function truncateLabel(s: string, max: number): string {
  return s.length > max ? s.slice(0, max) + '...' : s;
}

function buildItems({
  branch,
  isCurrent,
  isRemote,
  worktree,
  worktreePath,
  openSession,
  actions,
}: BranchSubmenuProps): MenuEntry[] {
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
        action: (row) => onDelete(branch, true, row),
        disabled: busy,
        destructive: true,
      },
    ];
  }

  const current = isCurrent ? 'This is the current branch' : undefined;

  const items: MenuEntry[] = [
    {
      label: `New branch from '${label}'…`,
      icon: <GitBranch />,
      testid: 'git-submenu-new-branch-from',
      action: () => onNewBranchFrom(branch),
    },
    ...(isWorktree ? [] : [{ separator: true } as const]),
    {
      label: 'Checkout',
      icon: <Check />,
      testid: 'git-submenu-checkout',
      action: () => onCheckout(branch),
      disabled: isCurrent || busy,
      localOnly: true,
      reason: current,
    },
    {
      label: 'Pull',
      icon: <ArrowDown />,
      testid: 'git-submenu-pull',
      action: () => onPull(branch),
      disabled: busy,
      localOnly: true,
    },
    {
      label: 'Push',
      icon: <ArrowUp />,
      testid: 'git-submenu-push',
      keepMenu: true,
      action: () => onPush(branch),
      disabled: busy,
    },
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
      disabled: busy,
      localOnly: true,
    },
    {
      label: 'Delete branch',
      icon: <Trash2 />,
      testid: 'git-submenu-delete',
      action: (row) => onDelete(branch, false, row),
      disabled: isCurrent || busy,
      localOnly: true,
      reason: current,
      destructive: true,
    },
  ];

  if (isWorktree) {
    if (openSession || (actions.onNewSession && worktreePath)) items.unshift({ separator: true });
    if (actions.onNewSession && worktreePath) {
      items.unshift({
        label: 'New session in this worktree',
        icon: <Plus />,
        testid: 'git-submenu-new-session',
        action: () => actions.onNewSession!(worktreePath, branch),
      });
    }
    if (openSession)
      items.unshift({
        label: 'Open session',
        icon: <MessageSquare />,
        testid: 'git-submenu-open-session',
        action: openSession,
      });
    if (actions.onDeleteWorktree) {
      items.push({
        label: 'Delete worktree',
        icon: <Trash2 />,
        testid: 'git-submenu-delete-worktree',
        action: (row) => actions.onDeleteWorktree!(worktree, worktreePath, branch, row),
        destructive: true,
      });
    }
  }

  return items;
}

export function BranchSubmenu(props: BranchSubmenuProps) {
  const items = buildItems(props).filter((item) => !props.worktree || 'separator' in item || !item.localOnly);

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
            disabledReason={item.reason}
            onSelect={(event) => {
              if (!item.destructive && !item.keepMenu) return item.action(event.target as HTMLElement);
              event.preventDefault();
              props.ask(item.action);
            }}
          >
            {item.icon}
            <FadeLabel className="flex-1">{item.label}</FadeLabel>
          </DropdownMenuItem>
        );
      })}
    </DropdownMenuSubContent>
  );
}
