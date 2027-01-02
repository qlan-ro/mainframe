import type { CredentialStatus, CredentialStorageErrorCode } from '@qlan-ro/mainframe-types';
import { WorkerUnavailable } from '@/features/projects/placement/worker-client';
import { workerInSentence } from '@/lib/daemon/local-target';

/** A refusal this page can give in place of the app's native side. */
export class NativeProblem extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

/** The code of a refusal by the worker or by the app's native side. */
export function problemCode(error: unknown): string | undefined {
  if (error === null || typeof error !== 'object' || !('code' in error)) return undefined;
  return typeof error.code === 'string' ? error.code : undefined;
}

const STORAGE: ReadonlySet<string | undefined> = new Set<CredentialStorageErrorCode>([
  'plaintext_not_accepted',
  'keychain_locked',
  'keychain_unavailable',
  'keychain_delete_failed',
  'storage_failed',
]);

/** The value was fine and only saving it failed, so the same call can be repeated. */
export const isStorageProblem = (error: unknown) => STORAGE.has(problemCode(error));

/** A request that never got an answer: `fetch` rejects with a `TypeError`. */
export const isOffline = (error: unknown) => error instanceof TypeError || error instanceof WorkerUnavailable;

const TEXT: Record<string, (worker: string) => string> = {
  unreachable: (worker) => `${worker} didn’t answer. Check that Mainframe runs there, then try again.`,
  not_offered: (worker) => `Mainframe on ${worker} is too old for credentials. Update it there.`,
  not_paired: (worker) => `Pair ${worker} again to use its credentials.`,
  unknown_worker: (worker) => `Pair ${worker} again to use its credentials.`,
  insecure_transport: (worker) => `${worker} is connected without encryption, so nothing can be approved for it.`,
  other_key: (worker) => `Another key controls credentials on ${worker}. Settings, Credentials explains what to do.`,
  other_worker: (worker) =>
    `${worker} doesn’t identify itself as the worker you paired, or this Mac knows that computer under another address. If you set it up anew, pair ${worker} again. Otherwise use it under the address you paired first.`,
  worker_records_unavailable: () =>
    'Mainframe couldn’t read or save which workers this Mac knows. Check that your disk isn’t full, then try again.',
  not_showable: () => 'This request can’t be shown safely, so it can’t be approved. Decline it.',
  app_token_required: (worker) =>
    `Nothing on ${worker} can be approved from this Mac. If ${worker} is a Mac, approve changes in Mainframe there. If it is a server, add it over SSH or start Mainframe there with MAINFRAME_STRICT_AUTH=1.`,
  approved_on_that_mac: (worker) => `Requests and changes on ${worker} are approved in Mainframe on that Mac.`,
  approved_nowhere: (worker) =>
    `Nothing on ${worker} can be approved yet. Add it over SSH, or start Mainframe there with MAINFRAME_STRICT_AUTH=1, then check again.`,
  app_keychain_unavailable: () =>
    'Mainframe couldn’t read its signing key from this Mac’s keychain. Unlock the keychain, then try again.',
  mac_only: () => 'Changes are approved in Mainframe on a Mac.',
  already_open: () => 'Another request is open. Answer it first.',
  window_unavailable: () => 'The approval window didn’t open. Try again.',
  keychain_locked: (worker) => `The keychain on ${worker} is locked. Unlock it, then try again.`,
  keychain_unavailable: (worker) => `The keychain on ${worker} can’t be used, so nothing was saved.`,
  keychain_delete_failed: (worker) => `The keychain on ${worker} didn’t delete the value. Try again.`,
  plaintext_not_accepted: (worker) => `Mainframe has no keychain on ${worker}, so nothing was saved.`,
  storage_failed: (worker) => `${worker} couldn’t save this. Its log says why.`,
  too_many_requests: () => 'Too many requests are waiting. Approve or decline some, then try again.',
  name_taken: () => 'Another credential has this name.',
  invalid_name: () => 'Use a name without line breaks, double spaces or invisible characters.',
  invalid_hosts: () => 'Enter exact host names like api.example.com, one per line. No paths, no wildcards.',
  signing_key_missing: (worker) => `${worker} doesn’t know this Mac yet. Open this page again to connect it.`,
  credential_not_found: () => 'This credential is gone.',
  grant_not_found: () => 'This access was already removed.',
  request_expired: () => 'This request expired. Ask again if you still need it.',
  request_used: () => 'This request was already answered.',
  request_not_found: () => 'This request is gone. Ask again if you still need it.',
  request_stale: () => 'Something changed since this was asked. Ask again.',
};

/** What to do about it, for a person. `worker` is the name the app knows it by. */
export function problemText(error: unknown, worker: string): string {
  const text = TEXT[isOffline(error) ? 'unreachable' : (problemCode(error) ?? '')]?.(workerInSentence(worker));
  if (text) return text.charAt(0).toUpperCase() + text.slice(1);
  return error instanceof Error && error.message ? error.message : 'That didn’t work. Try again.';
}

/** The same for a page that can't approve. Only a Mac refuses the file without encryption. */
export function blockedText(error: unknown, worker: string, { plaintextAllowed }: CredentialStatus): string {
  if (problemCode(error) !== 'app_token_required') return problemText(error, worker);
  return problemText({ code: plaintextAllowed ? 'approved_nowhere' : 'approved_on_that_mac' }, worker);
}

/** The same for a value that was not deleted. */
export function removalText(error: unknown, worker: string): string {
  if (problemCode(error) !== 'keychain_unavailable') return problemText(error, worker);
  return `The keychain on ${workerInSentence(worker)} can’t be used. It may still hold a value, so remove this again once it works.`;
}
