/**
 * Git REST wrappers for the daemon API.
 *
 * Read-only helpers (getGitStatus, getWorkingDiff) are preserved from the
 * original file. Branch/worktree write operations are added here for B1.
 *
 * All routes are under `/api/projects/:projectId/git/` and wrapped in the
 * `ApiResponse<T>` envelope — use `request<T>` for typed responses and
 * `requestEmpty` for routes that return `okEmpty` (no data field).
 */
import type {
  BranchListResult,
  FetchResult,
  GitCheckoutStatus,
  PullResult,
  PushResult,
  MergeResult,
  RebaseResult,
  DeleteBranchResult,
  DeleteWorktreeResult,
  UpdateAllResult,
  WorkingStat,
} from '@qlan-ro/mainframe-types';
import type { createHttpClient } from './http';
import type { CreateQuery } from './http-port';

export interface WorktreeEntry {
  path: string;
  branch: string | null;
}
export interface GitStatusFile {
  /** Repo-relative path. */
  path: string;
  /** Porcelain status code (e.g. 'M', 'A', 'D', '??', 'R'). */
  status: string;
  /** Source path of a rename or copy. */
  oldPath?: string;
}
export interface WorkingDiff {
  diff: string;
  original: string;
  modified: string;
  source: string;
}
export interface BranchDiffResponse {
  branch: string | null;
  baseBranch: string | null;
  mergeBase: string | null;
  files: { path: string; status: string; oldPath?: string }[];
}
export interface GitHubRemote {
  name: string;
  owner: string;
  repo: string;
}

type Http = Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request' | 'requestEmpty'>;

export function createGitApi(http: Http, createQuery: CreateQuery) {
  function projGit(port: number, projectId: string): string {
    return `${http.apiBase(port)}/api/projects/${encodeURIComponent(projectId)}/git`;
  }

  return {
    ...workingTree(http, createQuery, projGit),
    ...branches(http, projGit),
    ...remoteOperations(http, projGit),
    ...branchChanges(http, projGit),
    ...worktreeManagement(http, projGit),
    ...worktreeOffers(http),
  };
}

interface GitStatusResponse {
  files: GitStatusFile[];
  error?: string;
}

function chatQs(chatId?: string): string {
  return chatId ? `?chatId=${encodeURIComponent(chatId)}` : '';
}

function workingTree(http: Http, createQuery: CreateQuery, projGit: (port: number, projectId: string) => string) {
  /** Working-tree changes for a project (empty list when not a git repo). */
  async function getGitStatus(port: number, projectId: string, chatId?: string): Promise<GitStatusFile[]> {
    const qs = createQuery();
    if (chatId) qs.set('chatId', chatId);
    const suffix = qs.toString() ? `?${qs}` : '';
    const data = await http.request<GitStatusResponse>(
      'GET',
      `${http.apiBase(port)}/api/projects/${encodeURIComponent(projectId)}/git/status${suffix}`,
    );
    return data.files ?? [];
  }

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
    opts?: { base?: string; oldPath?: string; chatId?: string },
  ): Promise<WorkingDiff> {
    const qs = createQuery();
    qs.set('file', file);
    qs.set('source', 'git');
    if (opts?.base) qs.set('base', opts.base);
    if (opts?.oldPath) qs.set('oldPath', opts.oldPath);
    if (opts?.chatId) qs.set('chatId', opts.chatId);
    return http.request<WorkingDiff>(
      'GET',
      `${http.apiBase(port)}/api/projects/${encodeURIComponent(projectId)}/git/diff?${qs}`,
    );
  }

  /** Per-file +/- counts for the working tree, plus repo-wide totals. */
  const getWorkingStat = (port: number, projectId: string, chatId?: string): Promise<WorkingStat> =>
    http.request('GET', `${projGit(port, projectId)}/working-stat${chatQs(chatId)}`);

  /** Stage every change and commit with `message`; resolves with the new commit sha. */
  const gitCommit = (port: number, projectId: string, message: string, chatId?: string): Promise<{ commit: string }> =>
    http.request('POST', `${projGit(port, projectId)}/commit${chatQs(chatId)}`, { message });

  /** Exact revision, branch, upstream counts and dirty-file count for a project or linked worktree. */
  async function getGitCheckoutStatus(
    port: number,
    projectId: string,
    opts?: { chatId?: string; worktreePath?: string },
  ): Promise<GitCheckoutStatus> {
    const qs = createQuery();
    if (opts?.chatId) qs.set('chatId', opts.chatId);
    if (opts?.worktreePath) qs.set('worktreePath', opts.worktreePath);
    const suffix = qs.toString() ? `?${qs}` : '';
    return http.request<GitCheckoutStatus>('GET', `${projGit(port, projectId)}/checkout${suffix}`);
  }

  return { getGitStatus, getGitCheckoutStatus, getWorkingDiff, getWorkingStat, gitCommit };
}

function branches(http: Http, projGit: (port: number, projectId: string) => string) {
  const getGitBranch = (port: number, projectId: string, chatId?: string): Promise<{ branch: string | null }> =>
    http.request('GET', `${projGit(port, projectId)}/branch${chatQs(chatId)}`);

  const getGitBranches = (port: number, projectId: string, chatId?: string): Promise<BranchListResult> =>
    http.request('GET', `${projGit(port, projectId)}/branches${chatQs(chatId)}`);

  const gitCheckout = (port: number, projectId: string, branch: string, chatId?: string): Promise<void> =>
    http.requestEmpty('POST', `${projGit(port, projectId)}/checkout`, { branch, ...(chatId ? { chatId } : {}) });

  const gitCreateBranch = (
    port: number,
    projectId: string,
    name: string,
    startPoint?: string,
    chatId?: string,
  ): Promise<void> =>
    http.requestEmpty('POST', `${projGit(port, projectId)}/branch`, {
      name,
      ...(startPoint ? { startPoint } : {}),
      ...(chatId ? { chatId } : {}),
    });

  // Branch diffs (Changes tab — "Branch" mode)

  const getBranchDiffs = (port: number, projectId: string, chatId?: string): Promise<BranchDiffResponse> =>
    http.request('GET', `${projGit(port, projectId)}/branch-diffs${chatQs(chatId)}`);

  return { getGitBranch, getGitBranches, gitCheckout, gitCreateBranch, getBranchDiffs };
}

function remoteOperations(http: Http, projGit: (port: number, projectId: string) => string) {
  const gitFetch = (port: number, projectId: string, remote?: string, chatId?: string): Promise<FetchResult> =>
    http.request('POST', `${projGit(port, projectId)}/fetch`, {
      ...(remote ? { remote } : {}),
      ...(chatId ? { chatId } : {}),
    });

  const gitPull = (
    port: number,
    projectId: string,
    opts: { remote?: string; branch?: string; localBranch?: string; chatId?: string } = {},
  ): Promise<PullResult> => http.request('POST', `${projGit(port, projectId)}/pull`, { ...opts });

  const gitPush = (
    port: number,
    projectId: string,
    opts: { branch?: string; remote?: string; chatId?: string } = {},
  ): Promise<PushResult> => http.request('POST', `${projGit(port, projectId)}/push`, { ...opts });

  /** Remotes of the project repo that resolve to a GitHub `owner/repo`; others are omitted. */
  const listGitHubRemotes = async (port: number, projectId: string, chatId?: string): Promise<GitHubRemote[]> =>
    (
      await http.request<{ remotes: GitHubRemote[] }>(
        'GET',
        `${projGit(port, projectId)}/github-remotes${chatQs(chatId)}`,
      )
    ).remotes;

  return { gitFetch, gitPull, gitPush, listGitHubRemotes };
}

function branchChanges(http: Http, projGit: (port: number, projectId: string) => string) {
  const gitMerge = (port: number, projectId: string, branch: string, chatId?: string): Promise<MergeResult> =>
    http.request('POST', `${projGit(port, projectId)}/merge`, { branch, ...(chatId ? { chatId } : {}) });

  const gitRebase = (port: number, projectId: string, branch: string, chatId?: string): Promise<RebaseResult> =>
    http.request('POST', `${projGit(port, projectId)}/rebase`, { branch, ...(chatId ? { chatId } : {}) });

  // NOTE: the abort route returns ok(res, data) but the shape is only {aborted:boolean}.
  // We consume it as empty — the popover never reads the field.
  // Do NOT "fix" to http.request<{aborted:boolean}> and assert on a field nothing uses.
  const gitAbort = (port: number, projectId: string, chatId?: string): Promise<void> =>
    http.requestEmpty('POST', `${projGit(port, projectId)}/abort`, chatId ? { chatId } : {});

  const gitRenameBranch = (
    port: number,
    projectId: string,
    oldName: string,
    newName: string,
    chatId?: string,
  ): Promise<void> =>
    http.requestEmpty('POST', `${projGit(port, projectId)}/rename-branch`, {
      oldName,
      newName,
      ...(chatId ? { chatId } : {}),
    });

  const gitDeleteBranch = (
    port: number,
    projectId: string,
    name: string,
    opts: { force?: boolean; remote?: boolean; chatId?: string } = {},
  ): Promise<DeleteBranchResult> =>
    http.request('POST', `${projGit(port, projectId)}/delete-branch`, { name, ...opts });

  const gitUpdateAll = (port: number, projectId: string, chatId?: string): Promise<UpdateAllResult> =>
    http.request('POST', `${projGit(port, projectId)}/update-all`, chatId ? { chatId } : {});

  return { gitMerge, gitRebase, gitAbort, gitRenameBranch, gitDeleteBranch, gitUpdateAll };
}

function worktreeManagement(http: Http, projGit: (port: number, projectId: string) => string) {
  // Worktree helpers

  const getProjectWorktrees = async (port: number, projectId: string): Promise<WorktreeEntry[]> =>
    (await http.request<{ worktrees: WorktreeEntry[] }>('GET', `${projGit(port, projectId)}/worktrees`)).worktrees;

  /** The daemon answers 409 naming the work a delete would lose; it loses it only when sent back that answer's `confirmToken`. */
  const deleteWorktree = (
    port: number,
    projectId: string,
    worktreePath: string,
    branchName?: string,
    acknowledged?: string,
  ): Promise<DeleteWorktreeResult> =>
    http.request<DeleteWorktreeResult>('POST', `${projGit(port, projectId)}/delete-worktree`, {
      worktreePath,
      ...(branchName ? { branchName } : {}),
      ...(acknowledged ? { acknowledged } : {}),
    });

  /** Isolate the active session into a new worktree on `branchName` forked from `baseBranch`. */
  const enableWorktree = (port: number, chatId: string, baseBranch: string, branchName: string): Promise<void> =>
    http.requestEmpty('POST', `${http.apiBase(port)}/api/chats/${encodeURIComponent(chatId)}/enable-worktree`, {
      baseBranch,
      branchName,
    });

  /** Attach the active session to an existing worktree at `worktreePath` on `branchName`. */
  const attachWorktree = (port: number, chatId: string, worktreePath: string, branchName: string): Promise<void> =>
    http.requestEmpty('POST', `${http.apiBase(port)}/api/chats/${encodeURIComponent(chatId)}/attach-worktree`, {
      worktreePath,
      branchName,
    });

  return { getProjectWorktrees, deleteWorktree, enableWorktree, attachWorktree };
}

function worktreeOffers(http: Http) {
  /** Accept a raised worktree-switch offer: rebind the session and restart the agent there. */
  const acceptWorktreeOffer = (port: number, chatId: string, worktreePath: string): Promise<void> =>
    http.requestEmpty('POST', `${http.apiBase(port)}/api/chats/${encodeURIComponent(chatId)}/accept-worktree-offer`, {
      worktreePath,
    });

  /** Decline a raised worktree-switch offer; the session stays where it is. */
  const dismissWorktreeOffer = (port: number, chatId: string, worktreePath: string): Promise<void> =>
    http.requestEmpty('POST', `${http.apiBase(port)}/api/chats/${encodeURIComponent(chatId)}/dismiss-worktree-offer`, {
      worktreePath,
    });

  return { acceptWorktreeOffer, dismissWorktreeOffer };
}
