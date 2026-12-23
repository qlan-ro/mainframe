import { useEffect, useState } from 'react';
import type { CloudHandoffOffer, HandoffReadiness } from '@qlan-ro/mainframe-client-core/api/cloud-handoffs';
import type { Account } from '../cloud/account';
import { handoffsApi } from './offers';

const PRESENCE_MS = 15_000;
/** While someone looks at the dialog and waits. */
const WAITING_MS = 5000;

export interface SourceState {
  online: boolean;
  state: HandoffReadiness;
}

/**
 * Whether the sender's worker answers, and what holds the chat up there. Undefined until Cloud says, which blocks nothing. A change of `waiting`
 * asks again at once.
 */
export function useSourceState(account: Account | undefined, { id, projectId }: CloudHandoffOffer, waiting: boolean) {
  const [source, setSource] = useState<SourceState>();
  useEffect(() => {
    if (!account) return;
    let current = true;
    const check = () =>
      void handoffsApi(account, projectId)
        .sourceStatus(id)
        .then(
          (next) => current && setSource(next),
          () => current && setSource(undefined),
        );
    check();
    const timer = setInterval(check, waiting ? WAITING_MS : PRESENCE_MS);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [account, id, projectId, waiting]);
  return source;
}

export const sourceOfflineText = (from: string) =>
  `It’s on ${from}’s worker, which is offline. You can take it over when it’s back.`;
