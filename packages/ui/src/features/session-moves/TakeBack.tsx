import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { handoffsApi, refreshOffers } from './offers';
import { activeHandoffs } from './person-transfer';
import { describeProblem } from './review-rules';
import type { ChatOffer } from './use-chat-offer';

/** Ends the offer, also once the chat rests for its recipient. */
export function TakeBack({ sent, chatId }: { sent: ChatOffer; chatId: string }) {
  const { offer, account } = sent;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  async function takeBack() {
    setBusy(true);
    setError(undefined);
    try {
      await handoffsApi(account, offer.projectId).withdraw(offer.id);
      // Without an answer the next background round frees the chat.
      await activeHandoffs()
        .source.release(chatId, offer.id)
        .catch(() => undefined);
    } catch (e) {
      setError(`Couldn’t take it back. ${describeProblem(e).title}`);
    }
    await refreshOffers(account, offer.projectId).catch(() => undefined);
    setBusy(false);
  }
  return (
    <Button
      size="xs"
      variant="outline"
      busy={busy}
      error={error}
      onClick={() => void takeBack()}
      data-testid="offer-take-back"
    >
      Take back
    </Button>
  );
}
