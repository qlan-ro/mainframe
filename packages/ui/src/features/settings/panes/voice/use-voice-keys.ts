import { useCallback, useEffect, useState } from 'react';
import { ApiRequestError } from '@qlan-ro/mainframe-client-core/api/http';
import { isPersonalSsh } from '@/features/daemon/personal-worker';
import { LOCAL_WORKER } from '@/features/projects/placement/placement-store';
import { useActiveWorkerId, WorkerUnavailable } from '@/features/projects/placement/worker-client';
import { useWorkerChoices, type WorkerChoice } from '@/features/projects/placement/WorkerSelect';
import { hasVoiceKey, InsecureWorker } from '@/features/voice/voice-client';

export type KeyState =
  | { readonly kind: 'checking' | 'set' | 'none' }
  /** An SSH worker out of use: asking it would open its connection. */
  | { readonly kind: 'unasked' }
  | { readonly kind: 'failed'; readonly reason: string };

/** Why a worker did not answer about its key, or undefined when it refused the request itself. */
export function workerFailure(error: unknown, { id, label }: WorkerChoice): string | undefined {
  if (error instanceof WorkerUnavailable) return error.message;
  if (error instanceof InsecureWorker)
    return `${label} is paired over an unencrypted address, so a key can’t be sent there. Pair it again over HTTPS or SSH.`;
  const answered = error instanceof ApiRequestError;
  if (id === LOCAL_WORKER) return answered ? undefined : 'Mainframe on this Mac did not answer.';
  if (!answered) return `${label} is offline or unreachable.`;
  if (error.status === 401 || error.status === 403) return `Pair ${label} again to use it.`;
  if (error.status === 404 || error.status === 405) return `Update Mainframe on ${label} to use voice with it.`;
  return undefined;
}

export interface VoiceKeyRow {
  readonly worker: WorkerChoice;
  readonly state: KeyState;
}

/** Whether each of this person's workers holds a voice key, asked when the page opens. */
export function useVoiceKeys(): { rows: VoiceKeyRow[]; check: (worker: WorkerChoice) => Promise<void> } {
  const workers = useWorkerChoices();
  const activeId = useActiveWorkerId();
  const [states, setStates] = useState<Readonly<Record<string, KeyState>>>({});

  const check = useCallback(async (worker: WorkerChoice) => {
    const put = (state: KeyState) => setStates((all) => ({ ...all, [worker.id]: state }));
    put({ kind: 'checking' });
    try {
      put({ kind: (await hasVoiceKey(worker.id)) ? 'set' : 'none' });
    } catch (error) {
      console.warn('[voice] key state unavailable', worker.id, error);
      put({ kind: 'failed', reason: workerFailure(error, worker) ?? `${worker.label} could not say. Try again.` });
    }
  }, []);

  const asked = JSON.stringify(workers.filter(({ id }) => !isPersonalSsh(id) || id === activeId));
  useEffect(() => {
    for (const worker of JSON.parse(asked) as WorkerChoice[]) void check(worker);
  }, [asked, check]);

  return { rows: workers.map((worker) => ({ worker, state: states[worker.id] ?? { kind: 'unasked' } })), check };
}
