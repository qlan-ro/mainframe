import { useSyncExternalStore } from 'react';
import { useCloudAccount, type Account } from './account';
import { useKnownCloud, type KnownCloud } from './known';
import { useSharedWork } from './workspace';

export type CloudView =
  | { state: 'signed-out' }
  | { state: 'loading' }
  | { state: 'failed' }
  | { state: 'live'; account: Account; known: KnownCloud }
  /** Readable, nothing can change. `expired` means Cloud is reachable but wants a new sign-in. */
  | { state: 'saved'; reason: 'offline' | 'expired'; known: KnownCloud };

function subscribe(changed: () => void) {
  window.addEventListener('online', changed);
  window.addEventListener('offline', changed);
  return () => {
    window.removeEventListener('online', changed);
    window.removeEventListener('offline', changed);
  };
}

export function useCloudView(): CloudView {
  const work = useSharedWork();
  const known = useKnownCloud((s) => s.known);
  const restoring = useCloudAccount((s) => s.restoring);
  const online = useSyncExternalStore(subscribe, () => navigator.onLine);
  if (restoring) return { state: 'loading' };
  if (!work) return known ? { state: 'saved', reason: online ? 'expired' : 'offline', known } : { state: 'signed-out' };
  const own = known?.profile.id === work.account.profile.id ? known : null;
  if (work.snapshot && own) return { state: 'live', account: work.account, known: own };
  if (!work.failed && online) return { state: 'loading' };
  return own && (work.offline || !work.failed)
    ? { state: 'saved', reason: 'offline', known: own }
    : { state: 'failed' };
}
