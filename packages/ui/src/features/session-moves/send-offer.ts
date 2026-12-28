/** Offers a reviewed chat to a person: this worker notes what was agreed, Cloud carries the offer. */
import { CloudError, type CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudHandoffOffer } from '@qlan-ro/mainframe-client-core/api/cloud-handoffs';
import type { PersonReview } from '@qlan-ro/mainframe-client-core/api/person-handoffs';
import type { Account } from '../cloud/account';
import { transientCloudFailure } from '../cloud/transient';
import { makeWay } from './make-way';
import { leaving } from './move-flow';
import { handoffsApi } from './offers';
import { activeHandoffs } from './person-transfer';

export interface NewOffer {
  chatId: string;
  title: string;
  recipientId: string;
  review: PersonReview;
  /** New files the owner keeps here. */
  leftOut?: string[];
  /** The open offer this one replaces, as its owner was told. */
  replaces?: string;
  /** Sent again on a retry, so one review makes one offer. */
  requestId: string;
}

/** What the owner agrees to send, noted by the worker once per review. */
export async function noteAgreed(account: Account, project: CloudProject, offer: NewOffer) {
  const { chatId, recipientId, review, replaces, leftOut } = offer;
  await makeWay(account, project, chatId, replaces);
  const { advert, updatedAt, git } = review;
  const check = { advert, fingerprint: git.manifest.fingerprint, updatedAt, ...leaving(leftOut) };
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
