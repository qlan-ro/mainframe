export interface BranchInfo {
  name: string;
  current: boolean;
  tracking?: string;
  ahead?: number;
  behind?: number;
  worktree?: string;
  /** The checked-out worktree's path as git lists it; names the worktree when two share a directory name. */
  worktreePath?: string;
  /** When the branch's last commit was made, in Unix seconds. An older daemon leaves it out. */
  lastCommitAt?: number;
}

/** What git has started in a checkout and not finished. */
export type GitOperation = 'merge' | 'rebase';

export interface BranchListResult {
  current: string;
  local: BranchInfo[];
  remote: string[];
  worktrees: string[];
  activeOperation?: GitOperation;
  /** A merge brings `from` into `into`; a rebase puts `from` on top of `into`. */
  operationBranches?: { from: string; into: string };
}

/** Addition/deletion counts for a single working-tree file. */
export interface WorkingStatFile {
  path: string;
  additions: number;
  deletions: number;
}

/** Per-file working-tree stat counts plus repo-wide totals. */
export interface WorkingStat {
  files: WorkingStatFile[];
  totalAdditions: number;
  totalDeletions: number;
}

/** Read-only snapshot of a checkout's exact revision and dirty state. */
export interface GitCheckoutStatus {
  isGitRepo: boolean;
  /** null when not a git repo or HEAD is detached. */
  branch: string | null;
  /** Full HEAD commit hash, or null when not a git repo or unborn. */
  commit: string | null;
  ahead: number;
  behind: number;
  uncommitted: number;
}

export type FetchResult = {
  status: 'success';
  remote: string;
};

export type PullResult =
  | { status: 'success'; summary: { changes: number; insertions: number; deletions: number } }
  | { status: 'up-to-date' }
  | { status: 'conflict'; conflicts: string[]; message: string };

/** A file a merge leaves in conflict. `status` is git's: `UU`, or `DU` for one deleted in the branch you are on. */
export interface ConflictFile {
  path: string;
  status: string;
}

export type MergeResult =
  | { status: 'success'; summary: { commits: number; insertions: number; deletions: number } }
  | { status: 'conflict'; conflicts: string[]; message: string };

export type RebaseResult = { status: 'success' } | { status: 'conflict'; conflicts: string[]; message: string };

export interface AbortResult {
  /** False when no merge or rebase was in progress. git's refusal to abort one is an error response. */
  aborted: boolean;
}

export type PushResult =
  | {
      status: 'success';
      branch: string;
      remote: string;
      /** The branch on `remote` that received the commits; it can differ from `branch`. */
      remoteBranch: string;
    }
  | { status: 'rejected'; message: string };

export type DeleteBranchResult =
  { status: 'success' } | { status: 'not-merged'; message: string } | { status: 'is-current'; message: string };

export interface DeleteWorktreeResult {
  /** The worktree is gone but its branch stayed: the branch moved during the delete, or another checkout has it. */
  branchKept: boolean;
}

/** What became of a worktree whose removal was asked for. Only `removed` deleted both it and its branch. */
export type WorktreeRemoval =
  | 'removed'
  | 'branch_kept'
  | 'in_use'
  | 'uncommitted_changes'
  | 'unpushed_commits'
  | 'linked_files'
  | 'ignored_files'
  | 'refused';

/** `POST /api/chats/{id}/archive?deleteWorktree=true`. */
export interface ArchiveRequest {
  /**
   * The files the person was told go with the worktree, as the archive check named them. The worker
   * looks again once the session stopped, and keeps the worktree when another file is nowhere else.
   */
  changedCopies: string[];
}

/**
 * `POST /api/chats/{id}/archive-idle`: archives the session only while it is idle and still what the
 * person saw. The worker checks and archives in one step, and never deletes the worktree.
 */
export interface IdleArchiveRequest {
  expectedUpdatedAt: string;
  /**
   * The side chat that is deleted with it, null when it has none. `updatedAt` is the
   * `sideChatUpdatedAt` of the session the person saw, never read again for the request.
   */
  sideChat: { id: string; updatedAt: string } | null;
  /** The worktree that stays on disk. Null when it has none. */
  keepWorktree: string | null;
}

export interface ArchiveChatResult {
  /** Null when the archive did not ask for the worktree's removal, or the chat had none. */
  worktree: WorktreeRemoval | null;
}
