/** Above the composer: where this chat's offer to a person stands, and what its owner can do about it. */
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { mfToast } from '@/lib/toast';
import type { CloudMember } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudHandoffOffer } from '@qlan-ro/mainframe-client-core/api/cloud-handoffs';
import { MemberDevices, useWaitingDevices } from '../device-trust';
import { useKnownDaemonPort } from '../sessions/runtime/daemon-port-context';
import { openHandOff } from './hand-off-request';
import { handoffsApi, isOpenOffer, refreshOffers } from './offers';
import { refusedDevices } from './refused-devices';
import type { ChatOffer } from './use-chat-offer';

const KEY = 'mf:hand-offs-seen';

function seen(): string[] {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

function useDismissed(id: string) {
  const [dismissed, setDismissed] = useState(() => new Set(seen()));
  function dismiss() {
    const next = [...new Set([...seen(), id])].slice(-200);
    setDismissed(new Set(next));
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      /* Without storage the notice returns after a restart. */
    }
  }
  return { dismissed: dismissed.has(id), dismiss };
}

function bannerText({ offer, to }: ChatOffer): string | undefined {
  switch (offer.status) {
    case 'pending':
      return `Waiting for ${to} to take over. You can keep working until then, but later changes stay here.`;
    case 'accepted':
      return `${to} accepted. The chat moves while both workers are online.`;
    case 'declined':
      return `${to} declined. The chat is still yours.`;
    case 'expired':
      return `${to} didn’t answer within a week. The chat is still yours.`;
    default:
      return undefined;
  }
}

function TakeBack({ offer, account }: ChatOffer) {
  const [busy, setBusy] = useState(false);
  async function takeBack() {
    setBusy(true);
    try {
      await handoffsApi(account, offer.projectId).withdraw(offer.id);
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

/** The recipient's new device can't receive the chat until the owner compares a code with them. */
function RecipientDevices({ member, offer }: { member: CloudMember; offer: CloudHandoffOffer }) {
  const { waiting, trust } = useWaitingDevices(useKnownDaemonPort(), offer.projectId);
  const here = waiting.filter((peer) => peer.handoffId === offer.id);
  const trustHere: typeof trust = (peer) => trust(peer).then(() => refusedDevices.drop(offer.id));
  return (
    <div className="flex flex-col gap-2 pb-2 empty:hidden">
      <MemberDevices member={member} devices={{ waiting: here, trust: trustHere }} />
    </div>
  );
}

export function OfferBanner({ sent, chatId, localId }: { sent: ChatOffer; chatId: string; localId: string }) {
  const { offer } = sent;
  const { dismissed, dismiss } = useDismissed(offer.id);
  const text = bannerText(sent);
  if (!text || dismissed) return null;
  const answered = offer.status === 'declined' || offer.status === 'expired';
  return (
    <>
      {offer.status === 'accepted' && sent.recipient && <RecipientDevices member={sent.recipient} offer={offer} />}
      <div
        role="status"
        data-testid="offer-banner"
        data-status={offer.status}
        className="flex min-w-0 items-center gap-2 px-1.5 pb-2 text-xs text-muted-foreground"
      >
        <span className="min-w-0 flex-1 wrap-anywhere">{text}</span>
        {isOpenOffer(offer) && <TakeBack {...sent} />}
        {answered && (
          <>
            <Button size="xs" variant="ghost" onClick={dismiss} data-testid="offer-dismiss">
              Dismiss
            </Button>
            <Button
              size="xs"
              variant="outline"
              onClick={() => openHandOff({ chatId, localId, title: offer.title })}
              data-testid="offer-hand-off-again"
            >
              Hand off…
            </Button>
          </>
        )}
      </div>
    </>
  );
}
