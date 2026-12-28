import { useState } from 'react';
import type { CloudHandoffOffer } from '@qlan-ro/mainframe-client-core/api/cloud-handoffs';
import { Button } from '@/components/ui/button';
import type { Account } from '../cloud/account';
import { handoffsApi, isOpenOffer, refreshOffers } from './offers';
import { describeProblem } from './review-rules';

interface DeclineOfferProps {
  offer: CloudHandoffOffer;
  account: Account;
  close: () => void;
}

/** Also after accepting: the sender's worker may never come back. */
export function DeclineOffer({ offer, account, close }: DeclineOfferProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  async function decline() {
    setBusy(true);
    setError(undefined);
    try {
      await handoffsApi(account, offer.projectId).decline(offer.id);
      close();
    } catch (e) {
      setError(`Couldn’t decline. ${describeProblem(e).title}`);
    }
    await refreshOffers(account, offer.projectId).catch(() => undefined);
    setBusy(false);
  }
  if (!isOpenOffer(offer)) return null;
  return (
    <div className="flex min-w-0 items-center gap-2 sm:mr-auto">
      <Button
        variant="ghost"
        className="text-muted-foreground"
        busy={busy}
        error={error}
        onClick={() => void decline()}
        data-testid="take-over-decline"
      >
        Decline
      </Button>
    </div>
  );
}
