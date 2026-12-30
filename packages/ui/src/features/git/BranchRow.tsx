import { useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Check } from 'lucide-react';
import type { BranchInfo } from '@qlan-ro/mainframe-types';

import { FadeLabel } from '@/components/ui/fade-label';
import { StateWord } from '@/features/shared/StateWord';
import { DropdownMenuItem, DropdownMenuSub, DropdownMenuSubTrigger } from '@/components/ui/dropdown-menu';
import type { SessionCustom } from '../sessions/view-model/chat-to-thread-custom';
import { cn } from '@/lib/utils';
import { formatCompactTime } from '../sessions/compact-time';
import { BranchSubmenu, type BranchRowActions } from './BranchSubmenu';

export interface BranchRowProps {
  branch: BranchInfo;
  isCurrent: boolean;
  isRemote?: boolean;
  /** Enter in the search takes this one. */
  picked?: boolean;
  now: number;
  actions: BranchRowActions;
}

export const PICKED = { 'data-picked': '', className: 'bg-accent' };

const working = ({ hasPending, displayStatus }: SessionCustom) => !hasPending && displayStatus === 'working';

function SessionState({ custom }: { custom: SessionCustom }) {
  if (custom.hasPending) return <StateWord state={custom.waitingReason ?? 'needs-you'} />;
  return working(custom) ? <StateWord state="working" /> : null;
}

function BranchDivergence({ tracking, ahead, behind }: Pick<BranchInfo, 'tracking' | 'ahead' | 'behind'>) {
  if (!tracking) return <span className="shrink-0 text-xs text-muted-foreground">not pushed</span>;
  if (!ahead && !behind) return null;
  return (
    <span className="inline-flex shrink-0 items-center gap-2 font-mono text-xs text-foreground">
      {(ahead ?? 0) > 0 && (
        <span className="inline-flex items-center gap-px">
          <ArrowUp className="size-3 text-success" />
          {ahead}
        </span>
      )}
      {(behind ?? 0) > 0 && (
        <span className="inline-flex items-center gap-px">
          <ArrowDown className="size-3 text-muted-foreground" />
          {behind}
        </span>
      )}
    </span>
  );
}

export function BranchRow({ branch, isCurrent, isRemote = false, picked = false, now, actions }: BranchRowProps) {
  const { name, worktree, worktreePath } = branch;
  const [more, setMore] = useState(false);
  const row = useRef<HTMLDivElement>(null);
  const session = worktreePath ? actions.sessions.latestIn(worktreePath, name) : undefined;
  const openSession = session ? () => actions.sessions.openSession(session.id) : undefined;
  const busy = session && (session.custom.hasPending || working(session.custom));
  function select() {
    if (openSession) openSession();
    else if (worktreePath) actions.onNewSession?.(worktreePath, name);
    else if (!isCurrent) actions.onCheckout(name);
  }
  // The question takes the place of the actions, beside the branch it is about.
  function ask(question: (anchor: HTMLElement) => void) {
    setMore(false);
    row.current!.focus();
    question(row.current!.parentElement!);
  }
  return (
    <div
      className={cn('group/branch relative flex rounded-md items-center', picked && PICKED.className)}
      data-testid={worktree ? `git-worktree-row-${worktree}` : undefined}
    >
      <DropdownMenuItem
        data-testid={`git-branch-row-${name}`}
        data-picked={picked ? '' : undefined}
        ref={row}
        disabled={actions.busy}
        className="min-w-0 flex-1 py-1"
        onSelect={select}
      >
        <span className="w-4 shrink-0">{isCurrent && <Check className="size-4 text-primary" />}</span>
        <span className="min-w-0 flex-1">
          {session && <FadeLabel className="block text-sm">{session.title || 'Untitled session'}</FadeLabel>}
          {!session && <FadeLabel className="block text-sm">{name}</FadeLabel>}
          {worktree && (
            <span className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
              <FadeLabel>{session ? name : 'No session'}</FadeLabel>
              {!branch.tracking && <span aria-hidden>·</span>}
              <BranchDivergence {...branch} />
            </span>
          )}
        </span>
        {session && <SessionState custom={session.custom} />}
        {!worktree && !isRemote && <BranchDivergence {...branch} />}
      </DropdownMenuItem>
      {branch.lastCommitAt !== undefined && !busy && (
        <span className="pointer-events-none absolute right-2.5 text-xs text-muted-foreground group-focus-within/branch:opacity-0 group-hover/branch:opacity-0 group-has-data-open/branch:opacity-0">
          {formatCompactTime(branch.lastCommitAt * 1000, now)}
        </span>
      )}
      <DropdownMenuSub open={more} onOpenChange={setMore}>
        <DropdownMenuSubTrigger
          aria-label={`Actions for ${name}`}
          data-testid={`git-branch-actions-${name}`}
          className="shrink-0 opacity-0 group-hover/branch:opacity-100 group-focus-within/branch:opacity-100 data-[state=open]:opacity-100"
        />
        <BranchSubmenu
          branch={name}
          isCurrent={isCurrent}
          isRemote={isRemote}
          worktree={worktree}
          worktreePath={worktreePath}
          actions={actions}
          openSession={openSession}
          ask={ask}
        />
      </DropdownMenuSub>
    </div>
  );
}
