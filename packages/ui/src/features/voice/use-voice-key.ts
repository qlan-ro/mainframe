import { useEffect, useState } from 'react';
import type { CredentialRequestEnded } from '@qlan-ro/mainframe-types';
import { NativeProblem, problemCode, problemText } from '@/features/credentials/problems';
import { track } from '@/features/credentials/requests';
import { LOCAL_WORKER } from '@/features/projects/placement/placement-store';
import { getHost } from '@/lib/host';
import { askForVoiceKey, readVoiceKeyRequest, voiceApi } from './voice-client';

type Ended = Exclude<CredentialRequestEnded['outcome'], 'approved' | 'closed'>;

type KeyState =
  | { kind: 'idle'; problem?: string }
  | { kind: 'asking' }
  | { kind: 'waiting'; requestId: string; problem?: string }
  | { kind: Ended };

/** The window reports a decision at once; this finds one made elsewhere, and a request that ran out. */
const LOOK_MS = 3000;

function approval() {
  const native = getHost().credentialApproval;
  if (!native) throw new NativeProblem('mac_only');
  return native;
}

const explain = (error: unknown) => problemText(error, 'This Mac');

/** How a request ended that the window said nothing about, or null while it waits. */
async function outcomeOf(requestId: string): Promise<Ended | 'approved' | null> {
  try {
    await readVoiceKeyRequest(requestId);
    return null;
  } catch (error) {
    switch (problemCode(error)) {
      case 'request_used':
        return (await voiceApi.status()).hasKey ? 'approved' : 'declined';
      case 'request_expired':
        return 'expired';
      case 'request_not_found':
        return 'failed';
      default:
        return null;
    }
  }
}

/** Gets the OpenAI key into this computer's credential store, through the approval window. */
export function useVoiceKey(onSaved: () => void) {
  const [state, setState] = useState<KeyState>({ kind: 'idle' });
  const requestId = state.kind === 'waiting' ? state.requestId : null;

  useEffect(() => {
    if (requestId === null) return;
    let current = true;
    const end = (outcome: CredentialRequestEnded['outcome'] | null) => {
      if (!current || outcome === null || outcome === 'closed') return;
      if (outcome === 'approved') onSaved();
      else setState({ kind: outcome });
    };
    const timer = setInterval(() => {
      outcomeOf(requestId).then(end, (error: unknown) => console.warn('[voice] key request unavailable', error));
    }, LOOK_MS);
    const listening = getHost().credentialApproval?.onEnded((ended) => {
      if (ended.workerId === LOCAL_WORKER && ended.requestId === requestId) end(ended.outcome);
    });
    return () => {
      current = false;
      clearInterval(timer);
      void listening?.then((stop) => stop());
    };
  }, [requestId, onSaved]);

  async function show(id: string) {
    try {
      await approval().open(LOCAL_WORKER, id);
    } catch (error) {
      setState({ kind: 'waiting', requestId: id, problem: explain(error) });
    }
  }

  async function ask() {
    setState({ kind: 'asking' });
    try {
      await approval().check(LOCAL_WORKER);
      const request = await askForVoiceKey();
      track(LOCAL_WORKER, request);
      setState({ kind: 'waiting', requestId: request.id });
      await show(request.id);
    } catch (error) {
      setState({ kind: 'idle', problem: explain(error) });
    }
  }

  return { state, ask, show };
}
