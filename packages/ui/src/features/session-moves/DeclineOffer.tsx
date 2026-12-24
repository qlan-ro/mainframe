import { useState } from 'react';
import type { CloudHandoffOffer } from '@qlan-ro/mainframe-client-core/api/cloud-handoffs';
import { Button } from '@/components/ui/button';
import { mfToast } from '@/lib/toast';
import type { Account } from '../cloud/account';
import { handoffsApi, isOpenOffer, refreshOffers } from './offers';

interface DeclineOfferProps {
  offer: CloudHandoffOffer;
  account: Account;
  close: () => void;
}

/** Also after accepting: the sender's worker may never come back. */
export function DeclineOffer({ offer, account, close }: DeclineOfferProps) {
  const [busy, setBusy] = useState(false);
  async function decline() {
    setBusy(true);
    try {
      await handoffsApi(account, offer.projectId).decline(offer.id);
      close();
    } catch (e) {
      mfToast.error('Couldn’t decline the chat', { description: e instanceof Error ? e.message : undefined });
    }
    await refreshOffers(account, offer.projectId).catch(() => undefined);
    setBusy(false);
  }
  if (!isOpenOffer(offer)) return null;
  return (
    <Button
      variant="ghost"
      className="text-muted-foreground sm:mr-auto"
      disabled={busy}
      onClick={() => void decline()}
      data-testid="take-over-decline"
    >
      {busy ? 'Declining…' : 'Decline'}
    </Button>
  );
}
