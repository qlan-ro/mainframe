/**
 * Git REST wrappers for the daemon API.
 *
 * All routes are under `/api/projects/:projectId/git/` and wrapped in the
 * `ApiResponse<T>` envelope — use `request<T>` for typed responses and
 * `requestEmpty` for routes that return `okEmpty` (no data field).
 */
import type {
  AbortResult,
  BranchListResult,
  FetchResult,
  PullResult,
  PushResult,
  MergeResult,
  RebaseResult,
  DeleteBranchResult,
  DeleteWorktreeResult,
  UpdateAllResult,
} from '@qlan-ro/mainframe-types';
import type { CreateQuery } from './http-port';
import { gitCommits, gitWorkingTree } from './git-working-tree';
import {
  gitScopeBody,
  gitScopeQuery,
  type BranchDiffResponse,
  type GitHttp as Http,
  type GitHubRemote,
  type GitScope,
  type GitStatusFile,
  type GitWorkingTree,
  type WorkingDiff,
  type WorktreeEntry,
} from './git-types';

export type { BranchDiffResponse, GitHubRemote, GitScope, GitStatusFile, GitWorkingTree, WorkingDiff, WorktreeEntry };

export function createGitApi(http: Http, createQuery: CreateQuery) {
  function projGit(port: number, projectId: string): string {
    return `${http.apiBase(port)}/api/projects/${encodeURIComponent(projectId)}/git`;
  }

  return {
    ...gitWorkingTree(http, createQuery, projGit),
    ...gitCommits(http, createQuery, projGit),
    ...branches(http, createQuery, projGit),
    ...remoteOperations(http, createQuery, projGit),
    ...branchChanges(http, projGit),
    ...worktreeManagement(http, createQuery, projGit),
    ...worktreeOffers(http),
  };
}

function branches(http: Http, createQuery: CreateQuery, projGit: (port: number, projectId: string) => string) {
  const getGitBranch = (
    port: number,
    projectId: string,
    scope?: string | GitScope,
  ): Promise<{ branch: string | null }> =>
    http.request('GET', `${projGit(port, projectId)}/branch${gitScopeQuery(createQuery, scope)}`);

  const getGitBranches = (port: number, projectId: string, scope?: string | GitScope): Promise<BranchListResult> =>
    http.request('GET', `${projGit(port, projectId)}/branches${gitScopeQuery(createQuery, scope)}`);

  const gitCheckout = (port: number, projectId: string, branch: string, scope?: string | GitScope): Promise<void> =>
    http.requestEmpty('POST', `${projGit(port, projectId)}/checkout`, { branch, ...gitScopeBody(scope) });

  const gitCreateBranch = (
    port: number,
    projectId: string,
    name: string,
    startPoint?: string,
    scope?: string | GitScope,
  ): Promise<void> =>
    http.requestEmpty('POST', `${projGit(port, projectId)}/branch`, {
      name,
      ...(startPoint ? { startPoint } : {}),
      ...gitScopeBody(scope),
    });

  const getBranchDiffs = (port: number, projectId: string, scope?: string | GitScope): Promise<BranchDiffResponse> =>
    http.request('GET', `${projGit(port, projectId)}/branch-diffs${gitScopeQuery(createQuery, scope)}`);

  return { getGitBranch, getGitBranches, gitCheckout, gitCreateBranch, getBranchDiffs };
}

function remoteOperations(http: Http, createQuery: CreateQuery, projGit: (port: number, projectId: string) => string) {
  const gitFetch = (
    port: number,
    projectId: string,
    remote?: string,
    scope?: string | GitScope,
  ): Promise<FetchResult> =>
    http.request('POST', `${projGit(port, projectId)}/fetch`, {
      ...(remote ? { remote } : {}),
      ...gitScopeBody(scope),
    });

  const gitPull = (
    port: number,
    projectId: string,
    opts: { remote?: string; branch?: string; localBranch?: string; chatId?: string; folder?: string } = {},
  ): Promise<PullResult> => http.request('POST', `${projGit(port, projectId)}/pull`, { ...opts });

  const gitPush = (
    port: number,
    projectId: string,
    opts: { branch?: string; remote?: string; chatId?: string; folder?: string } = {},
  ): Promise<PushResult> => http.request('POST', `${projGit(port, projectId)}/push`, { ...opts });

  /** Remotes of the project repo that resolve to a GitHub `owner/repo`; others are omitted. */
  const listGitHubRemotes = async (
    port: number,
    projectId: string,
    scope?: string | GitScope,
  ): Promise<GitHubRemote[]> =>
    (
      await http.request<{ remotes: GitHubRemote[] }>(
        'GET',
        `${projGit(port, projectId)}/github-remotes${gitScopeQuery(createQuery, scope)}`,
      )
    ).remotes;

  return { gitFetch, gitPull, gitPush, listGitHubRemotes };
}

function branchChanges(http: Http, projGit: (port: number, projectId: string) => string) {
  const gitPreviewMerge = (
    port: number,
    projectId: string,
    branch: string,
    scope?: string | GitScope,
  ): Promise<string[]> =>
    http.request('POST', `${projGit(port, projectId)}/preview-merge`, { branch, ...gitScopeBody(scope) });

  const gitMerge = (port: number, projectId: string, branch: string, scope?: string | GitScope): Promise<MergeResult> =>
    http.request('POST', `${projGit(port, projectId)}/merge`, { branch, ...gitScopeBody(scope) });

  const gitRebase = (
    port: number,
    projectId: string,
    branch: string,
    scope?: string | GitScope,
  ): Promise<RebaseResult> =>
    http.request('POST', `${projGit(port, projectId)}/rebase`, { branch, ...gitScopeBody(scope) });

  const gitAbort = (port: number, projectId: string, scope?: string | GitScope): Promise<AbortResult> =>
    http.request('POST', `${projGit(port, projectId)}/abort`, gitScopeBody(scope));

  const gitRenameBranch = (
    port: number,
    projectId: string,
    oldName: string,
    newName: string,
    scope?: string | GitScope,
  ): Promise<void> =>
    http.requestEmpty('POST', `${projGit(port, projectId)}/rename-branch`, {
      oldName,
      newName,
      ...gitScopeBody(scope),
    });

  const gitDeleteBranch = (
    port: number,
    projectId: string,
    name: string,
    opts: { force?: boolean; remote?: boolean; chatId?: string; folder?: string } = {},
  ): Promise<DeleteBranchResult> =>
    http.request('POST', `${projGit(port, projectId)}/delete-branch`, { name, ...opts });

  const gitUpdateAll = (port: number, projectId: string, scope?: string | GitScope): Promise<UpdateAllResult> =>
    http.request('POST', `${projGit(port, projectId)}/update-all`, gitScopeBody(scope));

  return { gitPreviewMerge, gitMerge, gitRebase, gitAbort, gitRenameBranch, gitDeleteBranch, gitUpdateAll };
}

function worktreeManagement(
  http: Http,
  createQuery: CreateQuery,
  projGit: (port: number, projectId: string) => string,
) {
  const getProjectWorktrees = async (
    port: number,
    projectId: string,
    scope?: string | GitScope,
  ): Promise<WorktreeEntry[]> =>
    (
      await http.request<{ worktrees: WorktreeEntry[] }>(
        'GET',
        `${projGit(port, projectId)}/worktrees${gitScopeQuery(createQuery, scope)}`,
      )
    ).worktrees;

  /** The daemon answers 409 naming the work a delete would lose; it loses it only when sent back that answer's `confirmToken`. */
  const deleteWorktree = (
    port: number,
    projectId: string,
    worktreePath: string,
    branchName?: string,
    acknowledged?: string,
    scope?: string | GitScope,
  ): Promise<DeleteWorktreeResult> =>
    http.request<DeleteWorktreeResult>('POST', `${projGit(port, projectId)}/delete-worktree`, {
      worktreePath,
      ...(branchName ? { branchName } : {}),
      ...(acknowledged ? { acknowledged } : {}),
      ...gitScopeBody(scope),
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
