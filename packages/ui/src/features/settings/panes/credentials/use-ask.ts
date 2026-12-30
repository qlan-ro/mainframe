import { useState } from 'react';
import type { CredentialChange, CredentialRequest } from '@qlan-ro/mainframe-types';
import { problemCode, problemText } from '@/features/credentials/problems';
import { askFor, openRequest } from '@/features/credentials/requests';
import { mfToast } from '@/lib/toast';

export interface AskProblem {
  code?: string;
  text: string;
}

/** Turns a change into a request and opens the approval window for it. */
export function useAsk(worker: string) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<AskProblem | null>(null);

  /** Null when the worker refused the change. Once it is asked, a window that fails to open only says so. */
  async function ask(change: CredentialChange): Promise<CredentialRequest | null> {
    setBusy(true);
    setProblem(null);
    try {
      const request = await askFor(change);
      openRequest(request.id).catch((error: unknown) =>
        mfToast.error('The approval window didn’t open', {
          description: `${problemText(error, worker)} The request waits in Settings, Credentials.`,
        }),
      );
      return request;
    } catch (error) {
      setProblem({ code: problemCode(error), text: problemText(error, worker) });
      return null;
    } finally {
      setBusy(false);
    }
  }

  return { ask, busy, problem };
}
