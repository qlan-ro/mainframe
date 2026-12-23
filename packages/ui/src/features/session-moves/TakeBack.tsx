import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { mfToast } from '@/lib/toast';
import { handoffsApi, refreshOffers } from './offers';
import { activeHandoffs } from './person-transfer';
import type { ChatOffer } from './use-chat-offer';

/** Ends the offer, also once the chat rests for its recipient. */
export function TakeBack({ sent, chatId }: { sent: ChatOffer; chatId: string }) {
  const { offer, account } = sent;
  const [busy, setBusy] = useState(false);
  async function takeBack() {
    setBusy(true);
    try {
      await handoffsApi(account, offer.projectId).withdraw(offer.id);
      // Without an answer the next background round frees the chat.
      await activeHandoffs()
        .source.release(chatId, offer.id)
        .catch(() => undefined);
    } catch (e) {
      mfToast.error('Couldn’t take the chat back', { description: e instanceof Error ? e.message : undefined });
    }
    await refreshOffers(account, offer.projectId).catch(() => undefined);
    setBusy(false);
  }
  return (
    <Button size="xs" variant="outline" disabled={busy} onClick={() => void takeBack()} data-testid="offer-take-back">
      {busy ? 'Taking back…' : 'Take back'}
    </Button>
  );
}
