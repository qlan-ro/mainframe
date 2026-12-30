/**
 * Exact checkout snapshot for a project (or linked worktree) on a worker, and
 * comparison between origin and destination revisions. Full commit hashes are
 * used for equality; same commit never assumes identical working-tree files.
 */
import { workerInSentence } from '@/lib/daemon/local-target';
import type { GitCheckoutStatus } from '@qlan-ro/mainframe-types';
import { getGitCheckoutStatus } from '@/lib/api/git';

export type CheckoutInfo = GitCheckoutStatus;
export type CheckoutDiffKind = 'mismatch' | 'uncommitted' | 'unavailable';
export type CheckoutSummaryStatus = 'match' | CheckoutDiffKind;

export interface CheckoutDifference {
  kind: CheckoutDiffKind;
  message: string;
  /** Files or commits of the origin that the worker doesn't have. */
  staysBehind?: true;
}

export interface CheckoutComparison {
  status: CheckoutSummaryStatus;
  originCommit: string | null;
  workerCommit: string | null;
  differences: CheckoutDifference[];
}

export interface CheckoutReadOptions {
  folder?: string;
  worktreePath?: string;
}

/** undefined when the checkout could not be read. Never pass a foreign worker's path. */
export async function readCheckout(
  port: number,
  projectId: string,
  opts?: CheckoutReadOptions,
): Promise<CheckoutInfo | undefined> {
  const query =
    opts?.folder || opts?.worktreePath
      ? {
          ...(opts.folder ? { folder: opts.folder } : {}),
          ...(opts.worktreePath ? { worktreePath: opts.worktreePath } : {}),
        }
      : undefined;
  try {
    return await getGitCheckoutStatus(port, projectId, query);
  } catch (error) {
    console.warn('[run-on] checkout read failed', { error });
    return undefined;
  }
}

export const NOTHING_TO_COMPARE: CheckoutComparison = {
  status: 'match',
  originCommit: null,
  workerCommit: null,
  differences: [],
};

const plural = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;

export function formatCommitPair(a: string, b: string): [string, string] {
  if (a === b) return [a.slice(0, 7), b.slice(0, 7)];
  let len = 7;
  while (len < Math.min(a.length, b.length) && a.slice(0, len) === b.slice(0, len)) len += 4;
  return [a.slice(0, len), b.slice(0, len)];
}

function displayCommits(
  origin: CheckoutInfo | undefined,
  worker: CheckoutInfo | undefined,
): [string | null, string | null] {
  if (origin?.commit && worker?.commit) return formatCommitPair(origin.commit, worker.commit);
  return [origin?.commit?.slice(0, 7) ?? null, worker?.commit?.slice(0, 7) ?? null];
}

function summarizeStatus(differences: CheckoutDifference[]): CheckoutSummaryStatus {
  if (differences.length === 0) return 'match';
  if (differences.some((d) => d.kind === 'mismatch')) return 'mismatch';
  if (differences.some((d) => d.kind === 'uncommitted')) return 'uncommitted';
  return 'unavailable';
}

/** What only the origin has, whatever the worker's folder is. */
function leftOn(name: string, { ahead, uncommitted }: CheckoutInfo): CheckoutDifference[] {
  const stays = uncommitted === 1 ? 'stays' : 'stay';
  const out: CheckoutDifference[] = [
    { kind: 'mismatch', message: `${name} has ${plural(ahead, 'commit')} not pushed.`, staysBehind: true },
    {
      kind: 'uncommitted',
      message: `${plural(uncommitted, 'uncommitted file')} ${stays} on ${workerInSentence(name)}.`,
      staysBehind: true,
    },
  ];
  return out.filter(({ kind }) => (kind === 'mismatch' ? ahead : uncommitted) > 0);
}

function compareGitRepos(
  origin: CheckoutInfo,
  worker: CheckoutInfo,
  names: { origin: string; worker: string },
  commits: [string | null, string | null],
): CheckoutDifference[] {
  const out: CheckoutDifference[] = [];
  if (origin.branch !== worker.branch) {
    out.push({
      kind: 'mismatch',
      message: `${names.origin} is on ${origin.branch ?? 'detached HEAD'}; ${workerInSentence(names.worker)} is on ${worker.branch ?? 'detached HEAD'}.`,
      staysBehind: true,
    });
  }
  if (origin.commit == null && worker.commit == null) {
    out.push({
      kind: 'unavailable',
      message: `Neither ${workerInSentence(names.origin)} nor ${workerInSentence(names.worker)} has a commit yet, so revisions can’t be compared.`,
    });
  } else if (origin.commit == null) {
    out.push({ kind: 'unavailable', message: `${names.origin} has no commits yet.` });
  } else if (worker.commit == null) {
    out.push({ kind: 'unavailable', message: `${names.worker} has no commits yet.` });
  } else if (origin.commit !== worker.commit) {
    out.push({
      kind: 'mismatch',
      message: `${names.origin} is at ${commits[0]}; ${workerInSentence(names.worker)} is at ${commits[1]}.`,
      staysBehind: true,
    });
  }
  if (worker.behind > 0)
    out.push({
      kind: 'mismatch',
      message: `${names.worker} is ${plural(worker.behind, 'commit')} behind its upstream.`,
    });
  out.push(...leftOn(names.origin, origin));
  if (worker.uncommitted > 0) {
    out.push({
      kind: 'uncommitted',
      message: `${names.worker} has ${plural(worker.uncommitted, 'uncommitted file')}.`,
    });
  }
  return out;
}

/** Compares origin and worker checkouts using full commit hashes and working-tree state. */
export function compareCheckouts(
  origin: CheckoutInfo | undefined,
  worker: CheckoutInfo | undefined,
  names: { origin: string; worker: string },
): CheckoutComparison {
  const [originCommit, workerCommit] = displayCommits(origin, worker);
  const differences: CheckoutDifference[] = [];
  if (worker == null) {
    differences.push({
      kind: 'unavailable',
      message: `Couldn’t read the checkout on ${workerInSentence(names.worker)}.`,
    });
  } else if (origin == null) {
    differences.push({
      kind: 'unavailable',
      message: `Couldn’t read the checkout on ${workerInSentence(names.origin)} to compare.`,
    });
    if (!worker.isGitRepo)
      differences.push({ kind: 'unavailable', message: `${names.worker} is not a Git repository.` });
    else {
      if (worker.behind > 0)
        differences.push({
          kind: 'mismatch',
          message: `${names.worker} is ${plural(worker.behind, 'commit')} behind its upstream.`,
        });
      if (worker.uncommitted > 0)
        differences.push({
          kind: 'uncommitted',
          message: `${names.worker} has ${plural(worker.uncommitted, 'uncommitted file')}.`,
        });
    }
  } else if (!origin.isGitRepo || !worker.isGitRepo) {
    const message =
      !origin.isGitRepo && !worker.isGitRepo
        ? `Neither ${workerInSentence(names.origin)} nor ${workerInSentence(names.worker)} is a Git repository, so revisions can’t be compared.`
        : `${!origin.isGitRepo ? names.origin : names.worker} is not a Git repository, so revisions can’t be compared.`;
    differences.push({ kind: 'unavailable', message });
    if (origin.isGitRepo) differences.push(...leftOn(names.origin, origin));
  } else {
    differences.push(...compareGitRepos(origin, worker, names, [originCommit, workerCommit]));
  }
  return { status: summarizeStatus(differences), originCommit, workerCommit, differences };
}
