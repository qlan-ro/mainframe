/** Who approves the requests of a worker: this Mac, or, for a second Mac with a key of its own, that Mac. */
import { isPersonalSsh } from '@/features/daemon/personal-worker';
import { LOCAL_WORKER } from '@/features/projects/placement/placement-store';
import { credentialsApi } from '@/lib/api/credentials';
import { getHost } from '@/lib/host';
import { NativeProblem, problemCode } from './problems';

/** Another key controls the worker, or it only accepts one from the app on its own computer. */
const notThisKey = (error: unknown) => ['other_key', 'app_token_required'].includes(problemCode(error) ?? '');

const maybeMac = (workerId: string) => workerId !== LOCAL_WORKER && !isPersonalSsh(workerId);

/** The same refusal, unless the worker is another Mac: then where its requests are approved. Asks the active worker. */
export async function explainRefusal(workerId: string, error: unknown): Promise<unknown> {
  if (!maybeMac(workerId) || !notThisKey(error)) return error;
  // Only a Mac refuses the file without encryption.
  const { plaintextAllowed } = await credentialsApi.status();
  return plaintextAllowed ? error : new NativeProblem('approved_on_that_mac');
}

/** Whether the active worker is another Mac that approves its own requests. */
export async function approvesItself(workerId: string): Promise<boolean> {
  const approval = getHost().credentialApproval;
  if (!approval || !maybeMac(workerId)) return false;
  const { plaintextAllowed, signingKey } = await credentialsApi.status();
  // A check gives a worker without a key this Mac's, and only a person decides that.
  if (plaintextAllowed || !signingKey) return false;
  return approval.check(workerId).then(() => false, notThisKey);
}
