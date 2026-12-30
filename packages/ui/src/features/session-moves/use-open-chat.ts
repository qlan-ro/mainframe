import { useState } from 'react';
import { mfToast } from '@/lib/toast';
import { useDaemonSwitch } from '../daemon/active-daemon-context';
import { ChangedCheckout } from './open-continuation';

type Change = NonNullable<ReturnType<typeof useDaemonSwitch>>;

/** Opens a prepared chat. Files that changed since the last look come back in `changed` for another one. */
export function useOpenChat<T>(openWith: (chat: T, change: Change, reviewed?: string) => Promise<void>) {
  const change = useDaemonSwitch();
  const [busy, setBusy] = useState(false);
  const [stopped, setStopped] = useState<{ chat: T; at: ChangedCheckout }>();
  /** `quiet`: nobody asked for it, so a failure says nothing. */
  async function open(chat: T, reviewed?: string, quiet = false) {
    if (!change || busy) return;
    setBusy(true);
    try {
      await openWith(chat, change, reviewed);
      setStopped(undefined);
    } catch (e) {
      if (e instanceof ChangedCheckout) return setStopped({ chat, at: e });
      setStopped(undefined);
      if (!quiet)
        mfToast.error('Couldn’t open the session', { description: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy(false);
    }
  }
  return {
    ready: !!change && !busy,
    busy,
    changed: stopped?.at,
    dismiss: () => setStopped(undefined),
    open,
    confirm: async (reviewed: string) => stopped && open(stopped.chat, reviewed),
  };
}
