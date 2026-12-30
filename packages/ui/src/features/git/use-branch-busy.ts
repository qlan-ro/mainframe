/**
 * Busy-flag + toast-error wrapper for git branch actions.
 *
 * `withBusy` wraps an async fn: sets busy=true, runs the fn, catches and
 * toasts any thrown Error, then clears busy. Returns true on success, false
 * on error — callers use the boolean to decide whether to proceed.
 */
import { useCallback, useState } from 'react';
import { failureDetails } from '@/lib/toast-failure';
import { mfToast } from '@/lib/toast';

export interface BranchBusy {
  busy: boolean;
  /** Shows the work as busy and leaves its failure to the caller, such as an open question. */
  runBusy: (fn: () => Promise<void>) => Promise<void>;
  /** `id` makes a later failure replace the notice of this one. */
  withBusy: (title: string, fn: () => Promise<void>, id?: string) => Promise<boolean>;
}

export function useBranchBusy(): BranchBusy {
  const [busy, setBusy] = useState(false);

  const runBusy = useCallback(async (fn: () => Promise<void>): Promise<void> => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  }, []);

  const withBusy = useCallback(
    async (title: string, fn: () => Promise<void>, id?: string): Promise<boolean> => {
      try {
        await runBusy(fn);
        return true;
      } catch (err) {
        mfToast.error(title, { id, ...failureDetails(err, 'Git didn’t finish the operation.') });
        return false;
      }
    },
    [runBusy],
  );

  return { busy, runBusy, withBusy };
}
