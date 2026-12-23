import { useState } from 'react';
import { mfToast } from '@/lib/toast';
import { useDaemonSwitch } from '../daemon/active-daemon-context';
import { ChangedCheckout } from './open-continuation';

type Change = NonNullable<ReturnType<typeof useDaemonSwitch>>;

/** Opens a prepared chat. Files that changed since the last look come back in `changed` for another one. */
export function useOpenChat(openWith: (change: Change, reviewed?: string) => Promise<void>) {
  const change = useDaemonSwitch();
  const [busy, setBusy] = useState(false);
  const [changed, setChanged] = useState<ChangedCheckout>();
  async function open(reviewed?: string) {
    if (!change) return;
    setBusy(true);
    try {
      await openWith(change, reviewed);
      setChanged(undefined);
    } catch (e) {
      if (e instanceof ChangedCheckout) return setChanged(e);
      setChanged(undefined);
      mfToast.error(e instanceof Error ? e.message : 'Couldn’t open the chat.');
    } finally {
      setBusy(false);
    }
  }
  return { ready: !!change && !busy, busy, changed, dismiss: () => setChanged(undefined), open };
}
