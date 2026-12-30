/** Lets go of a chat's earlier offer, because its owner moves the chat or gives it to someone else. */
import { CloudError, type CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudHandoffOffer } from '@qlan-ro/mainframe-client-core/api/cloud-handoffs';
import type { Account } from '../cloud/account';
import { outcomeOf } from './offer-outcome';
import {
  handoffsApi,
  isEndedOffer,
  isOpenOffer,
  knownOffer,
  memberName,
  refreshOffers,
  useOffersStore,
} from './offers';
import { activeHandoffs } from './person-transfer';
import { ExplainedError, type Problem } from './review-rules';

const recipientOf = ({ projectId, recipientId }: CloudHandoffOffer) =>
  memberName(useOffersStore.getState().projects[projectId]?.members, recipientId);

export const acceptedProblem = (to: string): Problem => ({
  title: `${to} accepted this session`,
  detail: 'It’s on its way there. To give it to someone else or move it, take it back in the session first.',
});

/** Withdraws it unless the recipient was faster. */
async function withdraw(account: Account, offer: CloudHandoffOffer) {
  const failure = await handoffsApi(account, offer.projectId)
    .supersede(offer.id)
    .then(
      () => undefined,
      (error: unknown) => error,
    );
  // The list has to show it as over before the worker takes a new offer, or a background round ties that to this one.
  await refreshOffers(account, offer.projectId);
  if (!failure) return;
  const now = knownOffer(offer.projectId, offer.id);
  if (now && isEndedOffer(now)) return;
  if (failure instanceof CloudError && now?.status === 'accepted')
    throw new ExplainedError(acceptedProblem(recipientOf(now)));
  throw failure;
}

/** `shown` is the offer the owner was told about. Any other open one is theirs to look at first. */
export async function makeWay(
  account: Account,
  project: CloudProject,
  chatId: string,
  shown?: string,
  { source, arrivals } = activeHandoffs(),
) {
  const kept = (await arrivals.list()).outgoing.find((held) => held.chatId === chatId);
  if (!kept) return;
  const { offerId, sourceId, projectId } = kept;
  const offers = (await refreshOffers(account, project.id))?.offers ?? [];
  const known = offerId
    ? (offers.find(({ id }) => id === offerId) ?? (await outcomeOf(account, { projectId, offerId })))
    : offers.find((offer) => offer.sourceId === sourceId && isOpenOffer(offer));
  // Cloud can't say what became of it, so the worker keeps it and refuses another.
  if (offerId && !known) return;
  if (known && known !== 'gone' && isOpenOffer(known)) {
    if (known.id !== shown)
      throw new ExplainedError({
        title: `This session is offered to ${recipientOf(known)}`,
        detail: 'Handing it off withdraws that offer. Try again if you want that.',
      });
    await withdraw(account, known);
  }
  if (known === 'gone' || !known || known.status !== 'completed') await source.release(chatId, offerId);
}
