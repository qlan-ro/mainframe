import { useEffect } from 'react';
import { handOffDialogs } from './hand-off-request';
import type { HeldHandoff } from './held-handoffs';
import { openHeld } from './open-continuation';
import { ReviewCheckout } from './ReviewCheckout';
import { useOpenChat } from './use-open-chat';

/** Opens a chat this person took over earlier, and shows its files first if they changed since. */
export function TakenOverHost() {
  const { busy, changed, dismiss, open, confirm } = useOpenChat(openHeld);
  useEffect(() => {
    const show = (e: Event) => e instanceof CustomEvent && void open(e.detail as HeldHandoff);
    handOffDialogs.addEventListener('open-held', show);
    return () => handOffDialogs.removeEventListener('open-held', show);
  }, [open]);
  return changed && <ReviewCheckout change={changed} close={dismiss} confirm={confirm} busy={busy} />;
}
