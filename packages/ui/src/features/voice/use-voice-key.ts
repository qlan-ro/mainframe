import { useEffect, useState } from 'react';
import type { CredentialRequest, CredentialRequestEnded } from '@qlan-ro/mainframe-types';
import { NativeProblem, problemCode, problemText } from '@/features/credentials/problems';
import { track } from '@/features/credentials/requests';
import { useSaveValue } from '@/features/credentials/use-save-value';
import type { WorkerChoice } from '@/features/projects/placement/WorkerSelect';
import { getHost } from '@/lib/host';
import { acceptPlaintext, askForVoiceKey, readVoiceKeyRequest, savedSince } from './voice-client';

type Ended = Exclude<CredentialRequestEnded['outcome'], 'approved' | 'closed'>;

type KeyState =
  | { kind: 'idle'; problem?: string }
  /** This app has no approval window. */
  | { kind: 'unavailable' }
  | { kind: 'asking' }
  | { kind: 'waiting'; request: CredentialRequest; problem?: string }
  | { kind: Ended };

/** The window reports a decision at once; this finds one made elsewhere, and a request that ran out. */
const LOOK_MS = 3000;

function approval() {
  const native = getHost().credentialApproval;
  if (!native) throw new NativeProblem('mac_only');
  return native;
}

/** How a request ended that the window said nothing about, or null while it waits. */
async function outcomeOf(workerId: string, request: CredentialRequest): Promise<Ended | 'approved' | null> {
  try {
    await readVoiceKeyRequest(workerId, request.id);
    return null;
  } catch (error) {
    switch (problemCode(error)) {
      case 'request_used':
        return (await savedSince(workerId, request)) ? 'approved' : 'declined';
      case 'request_expired':
        return 'expired';
      case 'request_not_found':
        return 'failed';
      default:
        return null;
    }
  }
}

function useOutcome(workerId: string, request: CredentialRequest | null, ended: (o: Ended | 'approved') => void) {
  useEffect(() => {
    if (request === null) return;
    let current = true;
    const end = (outcome: CredentialRequestEnded['outcome'] | null) => {
      if (!current || outcome === null || outcome === 'closed') return;
      current = false;
      ended(outcome);
    };
    const timer = setInterval(() => {
      outcomeOf(workerId, request).then(end, (error: unknown) =>
        console.warn('[voice] key request unavailable', error),
      );
    }, LOOK_MS);
    const listening = getHost().credentialApproval?.onEnded((event) => {
      if (event.workerId === workerId && event.requestId === request.id) end(event.outcome);
    });
    return () => {
      current = false;
      clearInterval(timer);
      void listening?.then((stop) => stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `ended` only sets state or tells the parent
  }, [workerId, request]);
}

/** Gets the OpenAI key into one worker's credential store, through the approval window. */
export function useVoiceKey(worker: WorkerChoice, onSaved: () => void) {
  const [state, setState] = useState<KeyState>(() => ({
    kind: getHost().credentialApproval ? 'idle' : 'unavailable',
  }));
  const { save, consent } = useSaveValue({ label: worker.label, accept: () => acceptPlaintext(worker.id) });
  useOutcome(worker.id, state.kind === 'waiting' ? state.request : null, (outcome) =>
    outcome === 'approved' ? onSaved() : setState({ kind: outcome }),
  );
  const explain = (error: unknown) => problemText(error, worker.label);

  async function show(request: CredentialRequest) {
    try {
      await approval().open(worker.id, request.id);
    } catch (error) {
      setState({ kind: 'waiting', request, problem: explain(error) });
    }
  }

  async function ask() {
    setState({ kind: 'asking' });
    try {
      await approval().check(worker.id);
      const request = await save(() => askForVoiceKey(worker.id));
      track(worker.id, request);
      setState({ kind: 'waiting', request });
      await show(request);
    } catch (error) {
      if (problemCode(error) === 'mac_only') setState({ kind: 'unavailable' });
      else setState({ kind: 'idle', problem: explain(error) });
    }
  }

  return { state, ask, show, consent };
}
