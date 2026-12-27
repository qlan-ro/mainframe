/** The branch menu's own dialogs, and what they asked git for. */
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { mfToast } from '@/lib/toast';

export type BranchDialog = { kind: 'new-branch'; startFrom?: string } | { kind: 'rename'; target: string } | null;

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function useBranchDialog() {
  const [dialog, setDialog] = useState<BranchDialog>(null);
  const shown = useRef(dialog);
  useLayoutEffect(() => {
    shown.current = dialog;
    return () => {
      shown.current = null;
    };
  }, [dialog]);

  /** Closes the dialog that asked, or leaves the failure to it. Once it is gone, a toast says the failure. */
  const submit = useCallback(
    async (title: string, run: () => Promise<void>, reason: (message: string) => string = String) => {
      const asked = shown.current;
      try {
        await run();
      } catch (error) {
        if (asked && shown.current === asked) throw error;
        mfToast.error(title, { description: reason(messageOf(error)) });
        return;
      }
      if (shown.current === asked) setDialog(null);
    },
    [],
  );
  return { dialog, setDialog, submit };
}
