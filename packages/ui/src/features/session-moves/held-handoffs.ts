/** Chats handed to this person that already sit on one of their workers but aren't open yet. */
import { create } from 'zustand';
import type { IncomingHandoff } from '@qlan-ro/mainframe-client-core/api/person-handoffs';
import type { Account } from '../cloud/account';
import type { Asked, KnownWorker } from './known-workers';
import { outcomeOf, type Outcome } from './offer-outcome';
import { isEndedOffer, takenElsewhere, useOffersStore, type ProjectOffers } from './offers';
import { takeOverPlaces } from './take-over-places';

export type HeldHandoff = IncomingHandoff & {
  worker: KnownWorker;
  /** Names the worker to Cloud. */
  publicKey: string;
  /** Cloud's answer about an offer its list no longer shows. */
  outcome?: Outcome;
};

export const useHeldHandoffs = create<{ held: HeldHandoff[] }>(() => ({ held: [] }));

export const forgetHeld = () => useHeldHandoffs.setState({ held: [] });

/** The chat is open on this worker, or its copy there is gone. */
export function dropHeld(offerId: string, workerId: string) {
  if (takeOverPlaces.of(offerId) === workerId) takeOverPlaces.drop(offerId);
  useHeldHandoffs.setState(({ held }) => ({
    held: held.filter((chat) => chat.offerId !== offerId || chat.worker.id !== workerId),
  }));
}

const listed = (offerId: string) =>
  Object.values(useOffersStore.getState().projects)
    .flatMap(({ offers }) => offers)
    .find(({ id }) => id === offerId);

/** Only Cloud's word ends an offer: one it says nothing about keeps its copy. */
function isOver(offer: Outcome, publicKey: string, completed = false) {
  if (!offer || offer === 'gone') return false;
  return takenElsewhere(offer, publicKey) || (!completed && isEndedOffer(offer));
}

async function withOutcome(account: Account, chat: IncomingHandoff) {
  const asks = !chat.completed && !listed(chat.offerId);
  return { ...chat, outcome: asks ? await outcomeOf(account, chat) : undefined };
}

/** Discards the copies nobody can open any more, and returns the others. */
async function discardEnded(account: Account, { worker, client, held }: Asked): Promise<HeldHandoff[]> {
  const { publicKey, incoming } = held;
  const chats = await Promise.all(incoming.map((chat) => withOutcome(account, chat)));
  const known = new Set(chats.map((chat) => chat.offerId));
  const unprepared = takeOverPlaces.on(worker.id).filter((offerId) => !known.has(offerId));
  const over = new Set([
    ...chats
      .filter((chat) => isOver(listed(chat.offerId) ?? chat.outcome, publicKey, chat.completed))
      .map((chat) => chat.offerId),
    ...unprepared.filter((offerId) => isOver(listed(offerId), publicKey)),
  ]);
  if (account.signal.aborted) return [];
  await Promise.all(
    [...over].map((offerId) =>
      client.arrivals.discard(offerId).then(
        () => dropHeld(offerId, worker.id),
        () => undefined,
      ),
    ),
  );
  return chats.filter((chat) => !over.has(chat.offerId)).map((chat) => ({ ...chat, worker, publicKey }));
}

/** Drops what its sender took back or another worker has, and keeps the rest for the person to finish. */
export async function reconcileIncoming(account: Account, asked: Asked[]) {
  const found = (await Promise.all(asked.map((one) => discardEnded(account, one)))).flat();
  if (account.signal.aborted) return;
  for (const { offerId, worker } of found) takeOverPlaces.save(offerId, worker.id);
  const answered = new Set(asked.map(({ worker }) => worker.id));
  useHeldHandoffs.setState(({ held }) => ({
    held: [...held.filter(({ worker }) => !answered.has(worker.id)), ...found],
  }));
}

/**
 * Taken over for good: only this copy can go on. So can one whose project was deleted, since nobody can say
 * any more whether it was completed.
 */
export function isTakenOver(chat: HeldHandoff, byProject: Record<string, ProjectOffers>) {
  const offer = byProject[chat.projectId]?.offers.find(({ id }) => id === chat.offerId) ?? chat.outcome;
  if (!offer || offer === 'gone') return chat.completed || !!offer;
  return !takenElsewhere(offer, chat.publicKey) && (chat.completed || offer.status === 'completed');
}
