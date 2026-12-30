/** Reading a checkout's changes, and committing exactly what was read. */
import type { GitCheckoutStatus, RebaseResult, WorkingStat } from '@qlan-ro/mainframe-types';
import type { CreateQuery } from './http-port';
import {
  gitScopeQuery,
  type GitHttp,
  type GitScope,
  type GitStatusFile,
  type GitWorkingTree,
  type WorkingDiff,
} from './git-types';

export function gitWorkingTree(
  http: GitHttp,
  createQuery: CreateQuery,
  projGit: (port: number, projectId: string) => string,
) {
  /** The working tree's changes, with what a commit of exactly them has to send back. */
  const getGitWorkingTree = (port: number, projectId: string, scope?: string | GitScope): Promise<GitWorkingTree> =>
    http.request('GET', `${projGit(port, projectId)}/status${gitScopeQuery(createQuery, scope)}`);

  /** Working-tree changes for a project (empty list when not a git repo). */
  const getGitStatus = async (port: number, projectId: string, scope?: string | GitScope): Promise<GitStatusFile[]> =>
    (await getGitWorkingTree(port, projectId, scope)).files ?? [];

  /**
   * Diff for a single file: `original` is the file at `base` (default HEAD), read
   * from `oldPath` for a rename; `modified` is the working-tree file. Returns the
   * daemon's data as-is; a soft-error (untracked/clean file) yields empty strings
   * with success:true.
   */
  async function getWorkingDiff(
    port: number,
    projectId: string,
    file: string,
    opts?: { base?: string; oldPath?: string; chatId?: string; folder?: string },
  ): Promise<WorkingDiff> {
    const qs = createQuery();
    qs.set('file', file);
    qs.set('source', 'git');
    if (opts?.base) qs.set('base', opts.base);
    if (opts?.oldPath) qs.set('oldPath', opts.oldPath);
    if (opts?.chatId) qs.set('chatId', opts.chatId);
    if (opts?.folder !== undefined) qs.set('folder', opts.folder);
    return http.request<WorkingDiff>('GET', `${projGit(port, projectId)}/diff?${qs}`);
  }

  /** Per-file +/- counts for the working tree, plus repo-wide totals. */
  const getWorkingStat = (port: number, projectId: string, scope?: string | GitScope): Promise<WorkingStat> =>
    http.request('GET', `${projGit(port, projectId)}/working-stat${gitScopeQuery(createQuery, scope)}`);

  /** Exact revision, branch, upstream counts and dirty-file count for a project, folder or linked worktree. */
  async function getGitCheckoutStatus(
    port: number,
    projectId: string,
    opts?: { chatId?: string; folder?: string; worktreePath?: string },
  ): Promise<GitCheckoutStatus> {
    const qs = createQuery();
    if (opts?.chatId) qs.set('chatId', opts.chatId);
    if (opts?.folder !== undefined) qs.set('folder', opts.folder);
    if (opts?.worktreePath) qs.set('worktreePath', opts.worktreePath);
    const suffix = qs.toString() ? `?${qs}` : '';
    return http.request<GitCheckoutStatus>('GET', `${projGit(port, projectId)}/checkout${suffix}`);
  }

  return { getGitWorkingTree, getGitStatus, getGitCheckoutStatus, getWorkingDiff, getWorkingStat };
}

export function gitCommits(
  http: GitHttp,
  createQuery: CreateQuery,
  projGit: (port: number, projectId: string) => string,
) {
  /** Commits the listed changes with `message`; a 409 means the tree is no longer the one `treeState` names. */
  const gitCommit = (
    port: number,
    projectId: string,
    message: string,
    treeState: string,
    scope?: string | GitScope,
  ): Promise<{ commit: string; canUndo: boolean }> =>
    http.request('POST', `${projGit(port, projectId)}/commit${gitScopeQuery(createQuery, scope)}`, {
      message,
      treeState,
    });

  /** A message for the uncommitted changes, written from the session. Null when none could be written. */
  const gitWriteCommitMessage = async (port: number, projectId: string, chatId: string): Promise<string | null> => {
    const url = `${projGit(port, projectId)}/commit-message${gitScopeQuery(createQuery, chatId)}`;
    return (await http.request<{ message: string | null }>('POST', url, {})).message;
  };

  /** Takes back the newest commit and leaves its files staged. A 409 when it is no longer the newest, or is pushed. */
  const gitUndoCommit = (port: number, projectId: string, commit: string, scope?: string | GitScope): Promise<void> =>
    http.requestEmpty('POST', `${projGit(port, projectId)}/undo-commit${gitScopeQuery(createQuery, scope)}`, {
      commit,
    });

  /** Stages the listed changes and continues the stopped rebase. A 409 as for `gitCommit`. */
  const gitContinueRebase = (
    port: number,
    projectId: string,
    treeState: string,
    scope?: string | GitScope,
  ): Promise<RebaseResult> =>
    http.request('POST', `${projGit(port, projectId)}/continue-rebase${gitScopeQuery(createQuery, scope)}`, {
      treeState,
    });

  return { gitCommit, gitWriteCommitMessage, gitUndoCommit, gitContinueRebase };
}
