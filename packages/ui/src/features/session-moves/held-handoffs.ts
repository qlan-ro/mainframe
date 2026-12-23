/** Chats handed to this person that already sit on one of their workers but aren't open yet. */
import { create } from 'zustand';
import type { IncomingHandoff } from '@qlan-ro/mainframe-client-core/api/person-handoffs';
import type { Account } from '../cloud/account';
import type { Asked, KnownWorker } from './known-workers';
import { isEndedOffer, useOffersStore, type ProjectOffers } from './offers';
import { takeOverPlaces } from './take-over-places';

export type HeldHandoff = IncomingHandoff & { worker: KnownWorker };

export const useHeldHandoffs = create<{ held: HeldHandoff[] }>(() => ({ held: [] }));

export const forgetHeld = () => useHeldHandoffs.setState({ held: [] });

/** The chat is open, or its copy is gone. */
export function dropHeld(offerId: string) {
  takeOverPlaces.drop(offerId);
  useHeldHandoffs.setState(({ held }) => ({ held: held.filter((chat) => chat.offerId !== offerId) }));
}

/** Only Cloud's word ends an offer: one it doesn't list, or can't be asked about, keeps its copy. */
function ended(offerId: string) {
  return Object.values(useOffersStore.getState().projects).some(({ offers }) =>
    offers.some((offer) => offer.id === offerId && isEndedOffer(offer)),
  );
}

async function discardEnded({ worker, client, held }: Asked) {
  const completed = new Set(held.incoming.filter((chat) => chat.completed).map((chat) => chat.offerId));
  const here = new Set([...held.incoming.map((chat) => chat.offerId), ...takeOverPlaces.on(worker.id)]);
  const over = [...here].filter((offerId) => !completed.has(offerId) && ended(offerId));
  await Promise.all(
    over.map((offerId) =>
      client.arrivals.discard(offerId).then(
        () => dropHeld(offerId),
        () => undefined,
      ),
    ),
  );
  return new Set(over);
}

/** Drops what its sender took back and keeps the rest for the person to finish. */
export async function reconcileIncoming(account: Account, asked: Asked[]) {
  const over = await Promise.all(asked.map(discardEnded));
  if (account.signal.aborted) return;
  const found = asked.flatMap(({ worker, held }, i) =>
    held.incoming.filter((chat) => !over[i]!.has(chat.offerId)).map((chat) => ({ ...chat, worker })),
  );
  for (const { offerId, worker } of found) takeOverPlaces.save(offerId, worker.id);
  const answered = new Set(asked.map(({ worker }) => worker.id));
  useHeldHandoffs.setState(({ held }) => ({
    held: [...held.filter(({ worker }) => !answered.has(worker.id)), ...found],
  }));
}

/** Taken over for good: the sender's original is read-only and only this copy can go on. */
export const isTakenOver = (chat: HeldHandoff, byProject: Record<string, ProjectOffers>) =>
  chat.completed ||
  !!byProject[chat.projectId]?.offers.some(({ id, status }) => id === chat.offerId && status === 'completed');
