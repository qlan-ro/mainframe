import { useCallback, useEffect, useState } from 'react';
import { ApiRequestError } from '@qlan-ro/mainframe-client-core/api/http';
import { isPersonalSsh } from '@/features/daemon/personal-worker';
import { LOCAL_WORKER } from '@/features/projects/placement/placement-store';
import { useActiveWorkerId, WorkerOffline, WorkerUnavailable } from '@/features/projects/placement/worker-client';
import { useWorkerChoices, type WorkerChoice } from '@/features/projects/placement/WorkerSelect';
import { hasVoiceKey } from '@/features/voice/voice-client';
import { getHost } from '@/lib/host';

export type KeyState =
  | { readonly kind: 'checking' | 'set' | 'none' }
  /** An SSH worker out of use: asking it would open its connection. */
  | { readonly kind: 'unasked' }
  /** `refused`: asking again gets the same answer. */
  | { readonly kind: 'failed' | 'refused'; readonly reason: string };

/** The pairing is fine, but this connection looks like a program on that computer, as through a port forward. */
const APP_ONLY = 'voice_access_denied';

const isRefusal = (error: unknown) =>
  error instanceof ApiRequestError
    ? error.status === 401 || error.status === 403
    : error instanceof WorkerUnavailable && !(error instanceof WorkerOffline);

/** Why a worker did not answer about its key, or undefined when it refused the request itself. */
export function workerFailure(error: unknown, { id, label }: WorkerChoice): string | undefined {
  if (error instanceof WorkerUnavailable) return error.message;
  const answered = error instanceof ApiRequestError;
  if (id === LOCAL_WORKER) return answered ? undefined : 'Mainframe on this Mac did not answer.';
  if (!answered) return `${label} is offline or unreachable.`;
  if (error.code === APP_ONLY) return `Only Mainframe on ${label} itself can use its voice key. Set the key there.`;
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
      const reason = workerFailure(error, worker) ?? `${worker.label} could not say. Try again.`;
      put({ kind: isRefusal(error) ? 'refused' : 'failed', reason });
    }
  }, []);

  const asked = JSON.stringify(workers.filter(({ id }) => !isPersonalSsh(id) || id === activeId));
  useEffect(() => {
    for (const worker of JSON.parse(asked) as WorkerChoice[]) void check(worker);
  }, [asked, check]);

  // An approval can come after its dialog was closed.
  useEffect(() => {
    const listening = getHost().credentialApproval?.onEnded(({ workerId, outcome }) => {
      const worker = workers.find(({ id }) => id === workerId);
      if (worker && outcome === 'approved') void check(worker);
    });
    return () => void listening?.then((stop) => stop());
  }, [workers, check]);

  return { rows: workers.map((worker) => ({ worker, state: states[worker.id] ?? { kind: 'unasked' } })), check };
}
