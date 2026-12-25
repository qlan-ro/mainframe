import type { CreateQuery } from './http-port';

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

export function normalizeGitScope(scope?: string | GitScope): GitScope {
  return typeof scope === 'string' ? { chatId: scope } : (scope ?? {});
}

/** Where a session works: its chat's own folder, or the one picked before it has a chat. The daemon takes one of the two. */
export function folderScope(chatId?: string | null, draftFolder?: string): string | GitScope | undefined {
  return chatId || (draftFolder ? { folder: draftFolder } : undefined);
}

export function setScope(qs: ReturnType<CreateQuery>, scope?: string | GitScope): void {
  const { chatId, folder } = normalizeGitScope(scope);
  if (chatId) qs.set('chatId', chatId);
  if (folder !== undefined) qs.set('folder', folder);
}

export function gitScopeQuery(createQuery: CreateQuery, scope?: string | GitScope): string {
  const qs = createQuery();
  setScope(qs, scope);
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
