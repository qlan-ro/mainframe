import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { mfToast } from '@/lib/toast';
import { acceptedOffers, type AcceptedOffer } from './accepted-offers';
import { openCheck } from './hand-off-request';
import { activeHandoffs } from './person-transfer';
import { describeProblem } from './review-rules';
import type { ChatOffer } from './use-chat-offer';

function TryAgain({ sent, accepted }: { sent: ChatOffer; accepted: AcceptedOffer }) {
  const [busy, setBusy] = useState(false);
  const { chatId } = accepted;
  async function again() {
    setBusy(true);
    try {
      const prepared = await activeHandoffs().source.prepare(chatId, sent.offer.id);
      acceptedOffers.set(sent.offer.id, { ...accepted, prepared });
    } catch (e) {
      mfToast.error(describeProblem(e).title);
    }
    setBusy(false);
  }
  return (
    <Button size="xs" variant="outline" disabled={busy} onClick={() => void again()} data-testid="offer-try-again">
      {busy ? 'Checking…' : 'Try again'}
    </Button>
  );
}

/** What the sender can do about a chat somebody accepted and that can't go yet. */
export function AcceptedActions({ sent, accepted }: { sent: ChatOffer; accepted?: AcceptedOffer }) {
  const prepared = accepted?.prepared;
  if (!accepted || prepared?.state !== 'blocked' || prepared.by === 'busy') return null;
  if (prepared.by !== 'review') return <TryAgain sent={sent} accepted={accepted} />;
  return (
    <Button
      size="xs"
      variant="outline"
      onClick={() => openCheck({ chatId: accepted.chatId, sent })}
      data-testid="offer-check"
    >
      Check…
    </Button>
  );
}
