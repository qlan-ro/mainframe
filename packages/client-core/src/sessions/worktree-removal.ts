import type { WorktreeRemoval } from '@qlan-ro/mainframe-types';

export interface WorktreeRemovalNotice {
  title: string;
  body: string;
}

const KEPT: Record<Exclude<WorktreeRemoval, 'removed' | 'branch_kept'>, string> = {
  in_use: 'A session still runs in it.',
  uncommitted_changes: 'It has uncommitted changes.',
  unpushed_commits: 'Its HEAD has commits that no branch, tag or remote holds.',
  refused: 'Git refused to remove it, or could not confirm that it is clean.',
};

/** What to tell the person when an archive that asked for the worktree's removal kept some of it. */
export function worktreeRemovalNotice(worktree: WorktreeRemoval | null): WorktreeRemovalNotice | null {
  if (worktree === null || worktree === 'removed') return null;
  if (worktree === 'branch_kept') {
    return {
      title: 'Worktree deleted, branch kept',
      body: 'The session had switched branches, or its branch has commits that no other branch, tag or remote holds.',
    };
  }
  return {
    title: 'Worktree kept',
    body: `${KEPT[worktree]} Delete it from the branch menu when nothing in it is needed.`,
  };
}

/** What the worker found when asked whether an archive could delete the session's worktree. */
export interface WorktreeCheck {
  path: string;
  /** Why it must stay. Null when nothing would be lost. */
  reason: string | null;
  keepBranch: boolean;
}

export interface WorktreeVerdict {
  safe: boolean;
  message: string;
}

/** Whether an archive may offer to delete the worktree at `path`. Without a usable answer it may not. */
export function worktreeVerdict(check: WorktreeCheck | null, path: string): WorktreeVerdict {
  if (check?.path !== path || check.reason === '')
    return { safe: false, message: 'Couldn’t check the worktree. It will stay.' };
  if (check.reason) return { safe: false, message: `Keeping the worktree because ${check.reason}.` };
  if (check.keepBranch) return { safe: true, message: 'No unsaved work. The branch has unique commits and will stay.' };
  return { safe: true, message: 'No unsaved work.' };
}
