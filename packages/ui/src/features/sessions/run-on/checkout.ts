/**
 * What a worker's checkout of a project looks like, as far as the daemon's git
 * routes tell, and how it differs from the checkout the draft came from.
 * There is no commit id in those routes yet, so branch, ahead/behind and
 * uncommitted files are what can be compared.
 */
import { getGitBranches, getGitStatus } from '@/lib/api/git';

export interface CheckoutInfo {
  /** null: not a repository or detached. */
  branch: string | null;
  ahead: number;
  behind: number;
  uncommitted: number;
}

/** undefined when the checkout could not be read. */
export async function readCheckout(port: number, projectId: string): Promise<CheckoutInfo | undefined> {
  try {
    const [branches, status] = await Promise.all([getGitBranches(port, projectId), getGitStatus(port, projectId)]);
    const current = branches.local.find((b) => b.current) ?? branches.local.find((b) => b.name === branches.current);
    return {
      branch: branches.current || null,
      ahead: current?.ahead ?? 0,
      behind: current?.behind ?? 0,
      uncommitted: status.length,
    };
  } catch (error) {
    console.warn('[run-on] checkout read failed', { error });
    return undefined;
  }
}

const plural = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;

/** Every known way the worker's checkout may not hold what the origin has. Empty: nothing known differs. */
export function checkoutDifferences(
  origin: CheckoutInfo | undefined,
  worker: CheckoutInfo | undefined,
  names: { origin: string; worker: string },
): string[] {
  if (worker == null) return [`Couldn’t read the checkout on ${names.worker}.`];
  const out: string[] = [];
  if (origin == null) out.push(`Couldn’t read the checkout on ${names.origin} to compare.`);
  else {
    if (origin.branch !== worker.branch) {
      out.push(
        `${names.origin} is on ${origin.branch ?? 'no branch'}; ${names.worker} is on ${worker.branch ?? 'no branch'}.`,
      );
    }
    if (origin.ahead > 0) out.push(`${names.origin} has ${plural(origin.ahead, 'commit')} not pushed.`);
    if (origin.uncommitted > 0) out.push(`${plural(origin.uncommitted, 'uncommitted file')} stay on ${names.origin}.`);
  }
  if (worker.behind > 0) out.push(`${names.worker} is ${plural(worker.behind, 'commit')} behind its upstream.`);
  return out;
}
