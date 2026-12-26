/**
 * Git's binding of the app-wide confirm bridge. It exists only to pin the
 * `git-confirm-dialog` testid the git e2e specs assert, in one place instead of
 * at each of the four git call sites.
 */
import { requestConfirm, type ConfirmRequest } from '@/lib/confirm-bridge';
import { plainReason } from '@/lib/toast-failure';

export const requestGitConfirm = (opts: Omit<ConfirmRequest, 'testid'>): Promise<boolean> =>
  requestConfirm({ ...opts, testid: 'git-confirm-dialog' });

/** Rejects with the reason a question or a field can show in place of Git's raw output. */
export function gitReason(error: unknown): never {
  throw new Error(plainReason(error instanceof Error ? error.message : String(error)) || 'Git didn’t say why.');
}
