/** Above the composer: where this chat's offer to a person stands, and what its owner can do about it. */
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import type { CloudMember } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudHandoffOffer } from '@qlan-ro/mainframe-client-core/api/cloud-handoffs';
import { MemberDevices, useWaitingDevices } from '../device-trust';
import { useKnownDaemonPort } from '../sessions/runtime/daemon-port-context';
import { busyUntil, holdUpProblem, useAcceptedOffers, type AcceptedOffer } from './accepted-offers';
import { AcceptedActions } from './AcceptedActions';
import { openHandOff } from './hand-off-request';
import { isOpenOffer } from './offers';
import { refusedDevices } from './refused-devices';
import { TakeBack } from './TakeBack';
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

function acceptedText(to: string, prepared: AcceptedOffer['prepared'] | undefined): string {
  if (!prepared) return `${to} accepted. The chat moves while both workers are online.`;
  if (prepared.state === 'ready')
    return `${to} accepted and is getting the chat as it is now. To go on here, take it back.`;
  if (prepared.by === 'busy') return `${to} accepted. The chat goes over ${busyUntil(prepared)}.`;
  if (prepared.by === 'review') return `${to} accepted, but something new in the chat needs your OK before it goes.`;
  const { title, detail } = holdUpProblem(prepared);
  const problem = /[.!?]$/.test(title) ? title : `${title}.`;
  return `${to} accepted, but the chat can’t go yet. ${problem} ${detail}`.trim();
}

function bannerText({ offer, to }: ChatOffer, prepared?: AcceptedOffer['prepared']): string | undefined {
  switch (offer.status) {
    case 'pending':
      return `Waiting for ${to} to take over. What you do until then goes along.`;
    case 'accepted':
      return acceptedText(to, prepared);
    case 'declined':
      return `${to} declined. The chat is still yours.`;
    case 'expired':
      return `${to} didn’t answer within a week. The chat is still yours.`;
    default:
      return undefined;
  }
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
  const accepted = useAcceptedOffers((s) => s.byOffer[offer.id]);
  const text = bannerText(sent, accepted?.prepared);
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
        {offer.status === 'accepted' && <AcceptedActions sent={sent} accepted={accepted} />}
        {isOpenOffer(offer) && <TakeBack sent={sent} chatId={chatId} />}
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
