import { useEffect, useState } from 'react';
import type { CloudHandoffOffer } from '@qlan-ro/mainframe-client-core/api/cloud-handoffs';
import type { Account } from '../cloud/account';
import { handoffsApi } from './offers';

const PRESENCE_MS = 15_000;
const OFFLINE_AFTER_MS = 30_000;

export type SourceState = 'online' | 'connecting' | 'offline';

/** Whether the sender's worker answers. A change of `waiting` asks again at once. */
function useSourceOnline(account: Account | undefined, { id, projectId }: CloudHandoffOffer, waiting: boolean) {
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
  }, [account, id, projectId, waiting]);
  return online;
}

/**
 * Undefined until Cloud says, which blocks nothing. A worker that just started or lost its connection for a
 * moment counts as connecting. Only one that stays away is offline.
 */
export function useSourceState(...args: Parameters<typeof useSourceOnline>): SourceState | undefined {
  const online = useSourceOnline(...args);
  const [away, setAway] = useState(false);
  useEffect(() => {
    if (online !== false) return;
    const timer = setTimeout(() => setAway(true), OFFLINE_AFTER_MS);
    return () => {
      clearTimeout(timer);
      setAway(false);
    };
  }, [online]);
  if (online === undefined) return undefined;
  if (online) return 'online';
  return away ? 'offline' : 'connecting';
}
