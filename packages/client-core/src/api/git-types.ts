import type { GitOperation } from '@qlan-ro/mainframe-types';
import type { createHttpClient } from './http';
import type { CreateQuery } from './http-port';

export type GitHttp = Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request' | 'requestEmpty'>;

export interface GitScope {
  chatId?: string;
  folder?: string;
}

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
  /** Opaque. Differs once the file's content may have changed. An older daemon leaves it out. */
  version?: string;
}

export interface GitWorkingTree {
  files: GitStatusFile[];
  /** What a commit of exactly these files sends back. Absent outside a git repo. */
  treeState?: string;
  activeOperation?: GitOperation;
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
  /** During a rebase there is no comparison: `files` is empty and `baseBranch` null. */
  activeOperation?: GitOperation;
}

export interface GitHubRemote {
  name: string;
  owner: string;
  repo: string;
}

export function normalizeGitScope(scope?: string | GitScope): GitScope {
  return typeof scope === 'string' ? { chatId: scope } : (scope ?? {});
}

export function gitScopeQuery(createQuery: CreateQuery, scope?: string | GitScope): string {
  const { chatId, folder } = normalizeGitScope(scope);
  const qs = createQuery();
  if (chatId) qs.set('chatId', chatId);
  if (folder !== undefined) qs.set('folder', folder);
  const encoded = qs.toString();
  return encoded ? `?${encoded}` : '';
}

export function gitScopeBody(scope?: string | GitScope): GitScope {
  const { chatId, folder } = normalizeGitScope(scope);
  return {
    ...(chatId ? { chatId } : {}),
    ...(folder !== undefined ? { folder } : {}),
  };
}
