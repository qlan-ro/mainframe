/** Pushes what Review committed, and finds where a pull request for it starts. */
import { getBranchDiffs, gitPush, listGitHubRemotes, type GitScope } from '@/lib/api/git';
import { errorMessage } from '@/lib/error-message';

export interface CommitEnd {
  /** "3 files"; null for a merge that changed none. */
  files: string | null;
  /** Where the commit is now; absent while it is only on this computer. */
  place?: string;
  /** GitHub's page for a new pull request of the branch. Opening it creates nothing. */
  pullRequestUrl?: string;
  /** Why the push failed. */
  reason?: string;
}

const path = (...parts: string[]) => parts.map(encodeURIComponent).join('/');

export async function pushCommitted(
  port: number,
  projectId: string,
  checkout: string | GitScope | undefined,
): Promise<Omit<CommitEnd, 'files'>> {
  try {
    const scope = typeof checkout === 'string' ? { chatId: checkout } : checkout;
    const pushed = await gitPush(port, projectId, scope);
    if (pushed.status === 'rejected') return { reason: pushed.message };
    const { remote, remoteBranch } = pushed;
    const [remotes, comparison] = await Promise.all([
      listGitHubRemotes(port, projectId, checkout).catch(() => []),
      getBranchDiffs(port, projectId, checkout).catch(() => null),
    ]);
    const repo = remotes.find(({ name }) => name === remote);
    if (!repo) return { place: `${remote}/${remoteBranch}` };
    const base = comparison?.baseBranch;
    const isOwn = base && base !== remoteBranch && base !== comparison.branch;
    const branch = remoteBranch.split('/');
    const pullRequestUrl = `https://github.com/${path(repo.owner, repo.repo, 'compare', ...branch)}?expand=1`;
    return { place: 'GitHub', ...(isOwn && { pullRequestUrl }) };
  } catch (error) {
    return { reason: errorMessage(error) };
  }
}
