import { useState } from 'react';
import type { CloudHandoffOffer } from '@qlan-ro/mainframe-client-core/api/cloud-handoffs';
import { Button } from '@/components/ui/button';
import { mfToast } from '@/lib/toast';
import type { Account } from '../cloud/account';
import { handoffsApi, refreshOffers } from './offers';

interface DeclineOfferProps {
  offer: CloudHandoffOffer;
  account: Account;
  close: () => void;
}

/** Only an offer nobody accepted yet can be declined. */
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
  if (offer.status !== 'pending') return null;
  return (
    <Button
      variant="outline"
      className="sm:mr-auto"
      disabled={busy}
      onClick={() => void decline()}
      data-testid="take-over-decline"
    >
      {busy ? 'Declining…' : 'Decline'}
    </Button>
  );
}
