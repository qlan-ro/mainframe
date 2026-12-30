import { useCallback } from 'react';
import { getGitStatus, gitCheckout, type GitScope } from '@/lib/api/git';
import { announceTreeChange } from '@/features/review/use-tree-signals';
import { failureNotice } from '@/lib/failure-notice';
import { mfToast } from '@/lib/toast';
import { trackCheckout } from './pending-checkouts';

interface CheckoutProps {
  port: number;
  projectId: string;
  chatId?: string;
  scope: string | GitScope | undefined;
  current: string | undefined;
  /** For Switch back, which runs after its caller has finished. */
  onSwitchedBack?: () => void;
  loadBranches: () => Promise<void>;
  withBusy: (title: string, action: () => Promise<void>, id?: string) => Promise<boolean>;
}

/** Long enough to read the notice and reach its button. */
const SWITCH_BACK_MS = 8000;

/** Git carries uncommitted files to the other branch, or refuses before it touches one. */
async function cameAlong({
  port,
  projectId,
  scope,
}: Pick<CheckoutProps, 'port' | 'projectId' | 'scope'>): Promise<string | undefined> {
  try {
    const { length } = await getGitStatus(port, projectId, scope);
    if (length) return length === 1 ? 'Your changed file came along.' : `Your ${length} changed files came along.`;
  } catch (error) {
    console.warn('[git] could not count the files that came along', error);
  }
}

export function useCheckout(props: CheckoutProps): (branch: string) => Promise<boolean> {
  const { port, projectId, chatId, scope, current, onSwitchedBack, loadBranches, withBusy } = props;
  return useCallback(
    (target: string) => {
      const switchTo = async (branch: string, from: string | undefined): Promise<boolean> => {
        const failed = failureNotice('switch', projectId, scope);
        const checkout = () =>
          withBusy(
            `Couldn’t switch to ${branch}`,
            async () => {
              await gitCheckout(port, projectId, branch, scope);
              failed.clear();
              announceTreeChange();
              const back = from && from !== branch ? from : undefined;
              mfToast.success(`Switched to ${branch}`, {
                description: await cameAlong({ port, projectId, scope }),
                duration: SWITCH_BACK_MS,
                action: back
                  ? { label: 'Switch back', onClick: () => void switchTo(back, branch).then(onSwitchedBack) }
                  : undefined,
              });
              await loadBranches();
            },
            failed.id,
          );
        return chatId ? checkout() : trackCheckout(projectId, checkout);
      };
      return switchTo(target, current);
    },
    [port, projectId, chatId, scope, current, onSwitchedBack, loadBranches, withBusy],
  );
}
