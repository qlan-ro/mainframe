import { browserQuery } from './browser-query';
import { createGitApi } from '@qlan-ro/mainframe-client-core/api/git';
import * as http from './http';
export type {
  GitScope,
  WorktreeEntry,
  GitStatusFile,
  WorkingDiff,
  BranchDiffResponse,
  GitHubRemote,
} from '@qlan-ro/mainframe-client-core/api/git';

export const {
  getGitStatus,
  getGitCheckoutStatus,
  getWorkingDiff,
  getWorkingStat,
  gitCommit,
  getGitBranch,
  getGitBranches,
  gitCheckout,
  gitCreateBranch,
  gitFetch,
  gitPull,
  gitPush,
  gitMerge,
  gitRebase,
  gitAbort,
  gitRenameBranch,
  gitDeleteBranch,
  gitUpdateAll,
  getProjectWorktrees,
  deleteWorktree,
  enableWorktree,
  attachWorktree,
  acceptWorktreeOffer,
  dismissWorktreeOffer,
  getBranchDiffs,
  listGitHubRemotes,
} = createGitApi(http, browserQuery);
