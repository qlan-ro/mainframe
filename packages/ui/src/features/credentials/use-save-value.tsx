import { useRef, useState, type ReactNode } from 'react';
import { useActiveWorkerId, workerLabel } from '@/features/projects/placement/worker-client';
import { ConfirmDialog } from '@/features/shared/ConfirmDialog';
import { credentialsApi } from '@/lib/api/credentials';
import { problemCode, problemText } from './problems';

/**
 * Saves a secret on the active worker. One without a keychain refuses until the person accepts a file
 * without encryption, so this asks and then saves again. Render `consent` next to the control.
 */
export function useSaveValue(): {
  save: <T>(action: () => Promise<T>) => Promise<T>;
  explain: (error: unknown) => string;
  consent: ReactNode;
} {
  const worker = workerLabel(useActiveWorkerId());
  const [asking, setAsking] = useState(false);
  const answer = useRef<(accepted: boolean) => void>(undefined);

  async function save<T>(action: () => Promise<T>): Promise<T> {
    try {
      return await action();
    } catch (error) {
      if (problemCode(error) !== 'plaintext_not_accepted') throw error;
      const accepted = await new Promise<boolean>((resolve) => {
        answer.current = resolve;
        setAsking(true);
      });
      setAsking(false);
      if (!accepted) throw error;
      await credentialsApi.acceptPlaintext(true);
      return action();
    }
  }

  const consent = (
    <ConfirmDialog
      open={asking}
      testid="plaintext-consent"
      title="Save without encryption?"
      body={`${worker} has no keychain, so the value would go into a file that isn’t encrypted. Only your user account can open it, but every program that runs as you can read it, agents included. This then applies to every credential you save there.`}
      confirmLabel="Save in the file"
      onConfirm={() => answer.current?.(true)}
      onCancel={() => answer.current?.(false)}
    />
  );
  return { save, explain: (error) => problemText(error, worker), consent };
}
