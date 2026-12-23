import { useEffect, useState } from 'react';
import type { CloudHandoffOffer, HandoffReadiness } from '@qlan-ro/mainframe-client-core/api/cloud-handoffs';
import type { Account } from '../cloud/account';
import { handoffsApi } from './offers';

const PRESENCE_MS = 15_000;
/** While someone looks at the dialog and waits. */
const WAITING_MS = 5000;
const OFFLINE_AFTER_MS = 30_000;

export interface SourceState {
  presence: 'online' | 'connecting' | 'offline';
  /** What holds the chat up at the sender's worker. */
  state: HandoffReadiness;
}

interface Answer {
  online: boolean;
  state: HandoffReadiness;
}

/** What Cloud says about the sender's worker. A change of `waiting` asks again at once. */
function useAnswer(account: Account | undefined, { id, projectId }: CloudHandoffOffer, waiting: boolean) {
  const [answer, setAnswer] = useState<Answer>();
  useEffect(() => {
    if (!account) return;
    let current = true;
    const check = () =>
      void handoffsApi(account, projectId)
        .sourceStatus(id)
        .then(
          (next) => current && setAnswer(next),
          () => current && setAnswer(undefined),
        );
    check();
    const timer = setInterval(check, waiting ? WAITING_MS : PRESENCE_MS);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [account, id, projectId, waiting]);
  return answer;
}

/**
 * Undefined until Cloud says, which blocks nothing. A worker that just started or lost its connection for a
 * moment counts as connecting. Only one that stays away is offline.
 */
export function useSourceState(...args: Parameters<typeof useAnswer>): SourceState | undefined {
  const answer = useAnswer(...args);
  const online = answer?.online;
  const [away, setAway] = useState(false);
  useEffect(() => {
    if (online !== false) return;
    const timer = setTimeout(() => setAway(true), OFFLINE_AFTER_MS);
    return () => {
      clearTimeout(timer);
      setAway(false);
    };
  }, [online]);
  if (!answer) return undefined;
  if (answer.online) return { presence: 'online', state: answer.state };
  return { presence: away ? 'offline' : 'connecting', state: answer.state };
}
