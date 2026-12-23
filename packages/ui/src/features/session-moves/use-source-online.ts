import { useEffect, useState } from 'react';
import type { CloudHandoffOffer } from '@qlan-ro/mainframe-client-core/api/cloud-handoffs';
import type { Account } from '../cloud/account';
import { handoffsApi } from './offers';

const PRESENCE_MS = 15_000;

/** Whether the sender's worker answers. Undefined until Cloud says, which blocks nothing. */
export function useSourceOnline(account: Account | undefined, { id, projectId }: CloudHandoffOffer) {
  const [online, setOnline] = useState<boolean>();
  useEffect(() => {
    if (!account) return;
    let current = true;
    const check = () =>
      void handoffsApi(account, projectId)
        .sourceStatus(id)
        .then(
          (next) => current && setOnline(next.online),
          () => current && setOnline(undefined),
        );
    check();
    const timer = setInterval(check, PRESENCE_MS);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [account, id, projectId]);
  return online;
}

export const sourceOfflineText = (from: string) =>
  `It’s on ${from}’s worker, which is offline. You can take it over when it’s back.`;
