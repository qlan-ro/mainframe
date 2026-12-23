/** Offers a reviewed chat to a person: this worker keeps the files, Cloud carries the offer. */
import { CloudError, type CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudHandoffOffer } from '@qlan-ro/mainframe-client-core/api/cloud-handoffs';
import type { PersonReview } from '@qlan-ro/mainframe-client-core/api/person-handoffs';
import type { Account } from '../cloud/account';
import { transientCloudFailure } from '../cloud/transient';
import { outcomeOf } from './offer-outcome';
import { handoffsApi, isEndedOffer, isOpenOffer, refreshOffers } from './offers';
import { activeHandoffs } from './person-transfer';

export interface NewOffer {
  chatId: string;
  title: string;
  recipientId: string;
  review: PersonReview;
  /** Sent again on a retry, so one review makes one offer. */
  requestId: string;
}

/** Lets go of the files an earlier offer of this chat left behind. A live offer keeps its own. */
async function releaseEarlier(account: Account, projectId: string, chatId: string) {
  const { source, arrivals } = activeHandoffs();
  const kept = (await arrivals.list()).outgoing.find((held) => held.chatId === chatId);
  if (!kept) return;
  const offers = (await refreshOffers(account, projectId))?.offers ?? [];
  const { offerId, sourceId, projectId: earlier } = kept;
  const live = offers.some((offer) => offer.sourceId === sourceId && isOpenOffer(offer));
  const known = offerId
    ? (offers.find(({ id }) => id === offerId) ?? (await outcomeOf(account, { projectId: earlier, offerId })))
    : undefined;
  const over = offerId ? known === 'gone' || (!!known && isEndedOffer(known)) : !live;
  if (over) await source.release(chatId, offerId);
}

/** The files this worker keeps for the offer, taken once per review. */
export async function keepFiles(account: Account, project: CloudProject, { chatId, recipientId, review }: NewOffer) {
  await releaseEarlier(account, project.id, chatId);
  const { advert, updatedAt, git } = review;
  const check = { advert, fingerprint: git.manifest.fingerprint, updatedAt };
  const input = { check, projectId: project.id, ownerId: project.membershipId, recipientId };
  return (await activeHandoffs().source.offer(chatId, input)).sourceId;
}

const refused = (error: unknown) => error instanceof CloudError && error.status >= 400 && !transientCloudFailure(error);

export class OfferRefused extends Error {}

/** Throws `OfferRefused` once Cloud certainly made no offer. After any other failure it may have. */
export async function createOffer(
  account: Account,
  project: CloudProject,
  { chatId, title, recipientId, requestId }: NewOffer,
  sourceId: string,
): Promise<CloudHandoffOffer> {
  const { source } = activeHandoffs();
  let offer: CloudHandoffOffer;
  try {
    offer = await handoffsApi(account, project.id).create({ sourceId, recipientId, title, requestId });
  } catch (error) {
    if (!refused(error)) throw error;
    await source.release(chatId, null).catch(() => undefined);
    throw new OfferRefused((error as Error).message);
  }
  // Without this answer the next round tells the worker again.
  await source.offerSent(chatId, offer.id).catch(() => undefined);
  return offer;
}
