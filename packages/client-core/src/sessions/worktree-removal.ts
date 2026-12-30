import type { WorktreeRemoval } from '@qlan-ro/mainframe-types';

export interface WorktreeRemovalNotice {
  title: string;
  body: string;
}

const KEPT: Record<Exclude<WorktreeRemoval, 'removed' | 'branch_kept'>, string> = {
  in_use: 'A session still runs in it.',
  uncommitted_changes: 'It has uncommitted changes.',
  unpushed_commits: 'Its HEAD has commits that no branch, tag or remote holds.',
  linked_files: 'A file the session links to couldn’t be copied out of it.',
  ignored_files: 'It has ignored files that are nowhere else and that the question didn’t name.',
  refused: 'Git refused to remove it, or could not confirm that it is clean.',
};

/** What to tell the person when an archive that asked for the worktree's removal kept some of it. */
export function worktreeRemovalNotice(worktree: WorktreeRemoval | null): WorktreeRemovalNotice | null {
  if (worktree === null || worktree === 'removed') return null;
  if (worktree === 'branch_kept') {
    return {
      title: 'Worktree deleted, branch kept',
      body: 'The session had switched branches, or its branch has commits that aren’t in the default branch.',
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
  /** The branch stays: `unmerged` is on no other branch here. */
  keepBranch: boolean;
  /** The default branch its commits were compared with. */
  base: string | null;
  /** The first lines of the newest commits that aren't in `base`. `unmergedCount` counts all of them. */
  unmerged: string[];
  unmergedCount: number;
  /** Finished sub-agents that are archived along. */
  helpers: number;
  /** Files the chat links to that git doesn't keep. They stay with the session. */
  linkedFiles: { path: string; size: number }[];
  /**
   * Ignored files, like .env, that the project hasn't got or has otherwise, and linked ones that get
   * no copy. A folder ends in `/`. They go with the worktree.
   */
  changedCopies: string[];
}

export interface WorktreeVerdict {
  /** False when the worktree stays. The message then says why. */
  safe: boolean;
  /** The commits that aren't in the default branch, in the colour of a warning, before `message`. */
  warning?: string;
  message: string;
  /** They stay with the session. */
  files: WorktreeCheck['linkedFiles'];
  /** They go with the worktree and are nowhere else. The archive request sends them back. */
  lost: string[];
}

const stays = (message: string): WorktreeVerdict => ({ safe: false, message, files: [], lost: [] });

function unmergedWarning({ base, unmerged, unmergedCount }: WorktreeCheck): string {
  const where = base ? `in ${base}` : 'on another branch';
  const [newest] = unmerged;
  const name = newest ? `: “${newest}”` : '';
  if (unmergedCount === 1) return `One commit isn’t ${where}${name}.`;
  return `${unmergedCount} commits aren’t ${where}${name}${name && ` and ${unmergedCount - 1} more`}.`;
}

function whatGoes({ base, helpers, unmergedCount }: WorktreeCheck): string {
  if (!base) return 'Its commits are on another branch too.';
  const saved = unmergedCount === 0 ? `All its work is in ${base}.` : 'Its commits are on another branch too.';
  if (helpers === 0) return `${saved} The branch goes too.`;
  const along = helpers === 1 ? 'a finished sub-agent' : `${helpers} finished sub-agents`;
  return `${saved} The branch and ${along} go too.`;
}

/** Whether an archive may offer to delete the worktree at `path`. Without a usable answer it may not. */
export function worktreeVerdict(check: WorktreeCheck | null, path: string): WorktreeVerdict {
  if (check?.path !== path || check.reason === '') return stays('Mainframe couldn’t check it.');
  if (check.reason) return stays(`${check.reason[0]!.toUpperCase()}${check.reason.slice(1)}.`);
  const { linkedFiles: files, changedCopies: lost } = check;
  if (!check.keepBranch) return { safe: true, message: whatGoes(check), files, lost };
  const kept = `The branch stays, so you keep ${check.unmergedCount === 1 ? 'it' : 'them'}.`;
  return { safe: true, warning: unmergedWarning(check), message: kept, files, lost };
}

export function linkedFilesTitle(count: number): string {
  return count === 1
    ? '1 file isn’t in git. It stays with the session'
    : `${count} files aren’t in git. They stay with the session`;
}

export function lostFilesTitle(paths: string[]): string {
  if (paths.some((path) => path.endsWith('/'))) return 'These ignored files are only here. They go too';
  return paths.length === 1
    ? '1 ignored file is only here. It goes too'
    : `${paths.length} ignored files are only here. They go too`;
}
