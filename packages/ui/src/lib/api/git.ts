import { browserQuery } from './browser-query';
import { createGitApi } from '@qlan-ro/mainframe-client-core/api/git';
import * as http from './http';
export type {
  GitScope,
  WorktreeEntry,
  GitStatusFile,
  GitWorkingTree,
  WorkingDiff,
  BranchDiffResponse,
  GitHubRemote,
} from '@qlan-ro/mainframe-client-core/api/git';

export const {
  getGitWorkingTree,
  getGitStatus,
  getGitCheckoutStatus,
  getWorkingDiff,
  getWorkingStat,
  gitCommit,
  gitUndoCommit,
  gitContinueRebase,
  getGitBranch,
  getGitBranches,
  gitCheckout,
  gitCreateBranch,
  gitFetch,
  gitPull,
  gitPush,
  gitPreviewMerge,
  gitMerge,
  gitRebase,
  gitAbort,
  gitRenameBranch,
  gitDeleteBranch,
  getProjectWorktrees,
  deleteWorktree,
  enableWorktree,
  attachWorktree,
  acceptWorktreeOffer,
  dismissWorktreeOffer,
  getBranchDiffs,
  listGitHubRemotes,
} = createGitApi(http, browserQuery);
