/** Which local branches a new session's branch menu lists, and what its search matches. */
import { defaultFilter } from 'cmdk';
import type { BranchInfo } from '@qlan-ro/mainframe-types';

export const RECENT_BRANCHES = 5;

export function matchesSearch(label: string, query: string): boolean {
  return query === '' || defaultFilter(label, query) > 0;
}

/** Newest commit first. An older daemon gives no times, and its order stays. */
function newestFirst(branches: readonly BranchInfo[]): string[] {
  return [...branches].sort((a, b) => (b.lastCommitAt ?? 0) - (a.lastCommitAt ?? 0)).map((branch) => branch.name);
}

/** The checked branch and the newest others; with a search, every match, the best first. */
export function listedBranches(branches: readonly BranchInfo[], query: string, checked: string | null): string[] {
  const names = newestFirst(branches);
  if (query !== '') {
    return names
      .map((name) => ({ name, score: defaultFilter(name, query) }))
      .filter(({ score }) => score > 0)
      .sort((a, b) => b.score - a.score)
      .map(({ name }) => name);
  }
  const first = names.filter((name) => name === checked);
  return [...first, ...names.filter((name) => name !== checked)].slice(0, RECENT_BRANCHES);
}
