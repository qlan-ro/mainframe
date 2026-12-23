/** Chats other members want to hand to this person, and ones they took over but didn't open yet. Home and Project Home mount it; it renders nothing without one. */
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Item, ItemActions, ItemContent, ItemDescription, ItemTitle } from '@/components/ui/item';
import type { Account } from '../cloud/account';
import { useSharedWork } from '../cloud/workspace';
import { openTakeOver } from './hand-off-request';
import { isTakenOver, useHeldHandoffs, type HeldHandoff } from './held-handoffs';
import { handoffsApi, incomingOffers, refreshOffers, useOffersStore, type IncomingOffer } from './offers';
import { openHeld } from './open-continuation';
import { ReviewCheckout } from './ReviewCheckout';
import { useOpenChat } from './use-open-chat';

const PRESENCE_MS = 15_000;

/** Whether the sender's worker answers. Undefined until Cloud says, which blocks nothing. */
export function useSourceOnline(account: Account | undefined, { id, projectId }: IncomingOffer['offer']) {
  const [online, setOnline] = useState<boolean>();
  useEffect(() => {
    if (!account) return;
    let current = true;
    const check = () =>
      void handoffsApi(account, projectId)
        .sourceStatus(id)
        .then(
          (next) => current && setOnline(next.online),
          () => current && setOnline(undefined),
        );
    check();
    const timer = setInterval(check, PRESENCE_MS);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [account, id, projectId]);
  return online;
}

export const sourceOfflineText = (from: string) =>
  `It’s on ${from}’s worker, which is offline. You can take it over when it’s back.`;

function useDecline(account: Account, { id, projectId }: IncomingOffer['offer']) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function decline() {
    setBusy(true);
    setFailed(false);
    await handoffsApi(account, projectId)
      .decline(id)
      .catch(() => setFailed(true));
    await refreshOffers(account, projectId).catch(() => undefined);
    setBusy(false);
  }
  return { busy, failed, decline };
}

function describe(from: string, offline: boolean, held?: HeldHandoff): string {
  if (held) return `It’s on ${held.worker.label} and ready to look through.`;
  return offline ? sourceOfflineText(from) : 'Continue it on your own worker, with your own account.';
}

interface OfferRowProps {
  incoming: IncomingOffer;
  account: Account;
  /** Its files, once they are on one of this person's workers. */
  held?: HeldHandoff;
}

function OfferRow({ incoming, account, held }: OfferRowProps) {
  const { offer, from, project } = incoming;
  const online = useSourceOnline(account, offer);
  const { busy, failed, decline } = useDecline(account, offer);
  const offline = online === false && !held;
  return (
    <Item role="listitem" variant="outline" size="sm" className="bg-card" data-testid={`incoming-offer-${offer.id}`}>
      <ItemContent className="min-w-48">
        <ItemTitle className="w-auto wrap-anywhere">
          {from} handed you “{offer.title}”
        </ItemTitle>
        <ItemDescription className="line-clamp-none text-xs">
          {project.name} · {describe(from, offline, held)}
        </ItemDescription>
        {failed && (
          <p role="alert" className="text-xs text-fail">
            Couldn’t decline. Try again.
          </p>
        )}
      </ItemContent>
      <ItemActions>
        {offer.status === 'pending' && (
          <Button
            size="xs"
            variant="outline"
            disabled={busy}
            onClick={() => void decline()}
            data-testid={`incoming-offer-decline-${offer.id}`}
          >
            Decline
          </Button>
        )}
        <Button
          size="xs"
          disabled={busy || offline}
          onClick={() => openTakeOver(offer)}
          data-testid={`incoming-offer-take-over-${offer.id}`}
        >
          Take over…
        </Button>
      </ItemActions>
    </Item>
  );
}

/** A chat that is already this person's, on a worker where it never opened. */
function TakenRow({ held, project }: { held: HeldHandoff; project?: string }) {
  const { ready, busy, changed, dismiss, open } = useOpenChat((change, reviewed) => openHeld(held, change, reviewed));
  return (
    <Item role="listitem" variant="outline" size="sm" className="bg-card" data-testid={`taken-over-${held.offerId}`}>
      {changed && <ReviewCheckout change={changed} close={dismiss} confirm={open} busy={busy} />}
      <ItemContent className="min-w-48">
        <ItemTitle className="w-auto wrap-anywhere">“{held.title}” is yours</ItemTitle>
        <ItemDescription className="line-clamp-none text-xs">
          {project && `${project} · `}It’s on {held.worker.label}, but it hasn’t been opened yet.
        </ItemDescription>
      </ItemContent>
      <ItemActions>
        <Button size="xs" disabled={!ready} onClick={() => void open()} data-testid={`taken-over-open-${held.offerId}`}>
          {busy ? 'Opening…' : 'Open chat'}
        </Button>
      </ItemActions>
    </Item>
  );
}

/** In one local project, or in every shared project without it. */
function useIncoming(localId?: string) {
  const work = useSharedWork(localId);
  const byProject = useOffersStore((s) => (s.account === work?.account ? s.projects : undefined)) ?? {};
  const held = useHeldHandoffs((s) => s.held);
  const projects = localId ? (work?.project ? [work.project] : []) : (work?.snapshot?.projects ?? []);
  const taken = held
    .filter((chat) => isTakenOver(chat, byProject))
    .map((chat) => ({ held: chat, project: projects.find(({ id }) => id === chat.projectId)?.name }))
    .filter(({ project }) => !localId || project);
  const offers = incomingOffers(projects, byProject)
    .map((incoming) => ({ incoming, held: held.find((chat) => chat.offerId === incoming.offer.id) }))
    .filter((row) => !row.held?.completed);
  return { account: work?.account, offers, taken };
}

export function IncomingOffers({ localId }: { localId?: string }) {
  const { account, offers, taken } = useIncoming(localId);
  if (!account || !(offers.length + taken.length)) return null;
  return (
    <div role="list" aria-label="Chats handed to you" className="flex flex-col gap-2" data-testid="incoming-offers">
      {taken.map((chat) => (
        <TakenRow key={chat.held.offerId} {...chat} />
      ))}
      {offers.map((row) => (
        <OfferRow key={row.incoming.offer.id} {...row} account={account} />
      ))}
    </div>
  );
}
