/** Chats other members want to hand to this person. Home and Project Home mount it; it renders nothing without one. */
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Item, ItemActions, ItemContent, ItemDescription, ItemTitle } from '@/components/ui/item';
import type { Account } from '../cloud/account';
import { useSharedWork } from '../cloud/workspace';
import { openTakeOver } from './hand-off-request';
import { handoffsApi, incomingOffers, refreshOffers, useOffersStore, type IncomingOffer } from './offers';
import { sourceOnline } from './person-transfer';

const PRESENCE_MS = 15_000;

/** Whether the sender's worker answers. Undefined until known. */
export function useSourceOnline(account: Account | undefined, { id, projectId }: IncomingOffer['offer']) {
  const [online, setOnline] = useState<boolean>();
  useEffect(() => {
    if (!account) return;
    let current = true;
    const check = () =>
      void sourceOnline(account, { id, projectId }).then((next) => {
        if (current) setOnline(next);
      });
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

function OfferRow({ incoming, account }: { incoming: IncomingOffer; account: Account }) {
  const { offer, from, project } = incoming;
  const online = useSourceOnline(account, offer);
  const { busy, failed, decline } = useDecline(account, offer);
  const offline = online === false;
  return (
    <Item role="listitem" variant="outline" size="sm" className="bg-card" data-testid={`incoming-offer-${offer.id}`}>
      <ItemContent className="min-w-48">
        <ItemTitle className="w-auto wrap-anywhere">
          {from} handed you “{offer.title}”
        </ItemTitle>
        <ItemDescription className="line-clamp-none text-xs">
          {project.name} ·{' '}
          {offline ? sourceOfflineText(from) : 'Continue it on your own worker, with your own account.'}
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

/** Offers in one local project, or in every shared project without it. */
export function useIncomingOffers(localId?: string): IncomingOffer[] {
  const work = useSharedWork(localId);
  const byProject = useOffersStore((s) => (s.account === work?.account ? s.projects : undefined));
  const projects = localId ? (work?.project ? [work.project] : []) : (work?.snapshot?.projects ?? []);
  return byProject ? incomingOffers(projects, byProject) : [];
}

export function IncomingOffers({ localId }: { localId?: string }) {
  const account = useSharedWork(localId)?.account;
  const offers = useIncomingOffers(localId);
  if (!account || !offers.length) return null;
  return (
    <div role="list" aria-label="Chats handed to you" className="flex flex-col gap-2" data-testid="incoming-offers">
      {offers.map((incoming) => (
        <OfferRow key={incoming.offer.id} incoming={incoming} account={account} />
      ))}
    </div>
  );
}
