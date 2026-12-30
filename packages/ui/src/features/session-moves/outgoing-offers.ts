/**
 * The sender's side while an offer is out. Once it is accepted, the worker with the chat prepares it and sends it to
 * whoever Cloud says is waiting. When the offer is over the original becomes read-only or goes on.
 */
import { CloudError } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudHandoffOffer } from '@qlan-ro/mainframe-client-core/api/cloud-handoffs';
import type { OutgoingHandoff } from '@qlan-ro/mainframe-client-core/api/person-handoffs';
import type { Account } from '../cloud/account';
import { acceptedOffers } from './accepted-offers';
import { RelayRefused } from '../cloud/relay-device';
import type { Asked } from './known-workers';
import { outcomeOf, type Outcome } from './offer-outcome';
import { handoffsApi, isOpenOffer, knownOffer, refreshOffers, sentOffers, type WatchedProject } from './offers';
import { readiness } from './prepare-accepted';
import { refusedDevices } from './refused-devices';
import { rememberMove } from './status';

const holders = new Map<string, string>();

/** The worker that has an offer's files, so a round needn't ask the others. */
export const rememberHolder = (offerId: string, workerId: string) => holders.set(offerId, workerId);

export const openSent = (projects: readonly WatchedProject[]) => projects.flatMap(sentOffers).filter(isOpenOffer);

export const holdersOf = (offers: readonly CloudHandoffOffer[]) =>
  new Set(offers.flatMap(({ id }) => holders.get(id) ?? []));

/** The offer the files are kept for. The worker may not know it yet, if Cloud's answer was lost on the way. */
function offerOf(held: OutgoingHandoff, projects: readonly WatchedProject[]): CloudHandoffOffer | undefined {
  const project = projects.find(({ id }) => id === held.projectId);
  const sent = project ? sentOffers(project) : [];
  if (held.offerId) return sent.find(({ id }) => id === held.offerId);
  return sent.find((offer) => offer.sourceId === held.sourceId && isOpenOffer(offer));
}

/** The offer with the moment it was accepted, which the stream has to name. */
async function accepted(account: Account, offer: CloudHandoffOffer) {
  if (offer.status === 'accepted') return offer;
  await refreshOffers(account, offer.projectId);
  const fresh = knownOffer(offer.projectId, offer.id);
  return fresh?.status === 'accepted' ? fresh : undefined;
}

const isUnknownDevice = (answer: PromiseSettledResult<unknown>) =>
  answer.status === 'rejected' &&
  answer.reason instanceof RelayRefused &&
  answer.reason.refusal?.reason === 'unverified';

/** Asking Cloud also tells the recipient that this worker is online, so only a worker that answered gets here. */
async function serve(
  account: Account,
  offer: CloudHandoffOffer,
  chatId: string,
  asked: Asked,
  full: boolean,
): Promise<void> {
  const { worker, client, held } = asked;
  const state = await readiness(offer, chatId, asked, full);
  const answer = await handoffsApi(account, offer.projectId).source(offer.id, held.publicKey, state);
  if (answer.accepted && offer.status === 'pending') {
    const current = await accepted(account, offer);
    return current && serve(account, current, chatId, asked, full);
  }
  const { grants } = answer;
  if (!grants.length) return;
  const answers = await Promise.allSettled(grants.map((grant) => client.source.serve(chatId, offer, grant)));
  if (answers.some(({ status }) => status === 'fulfilled')) refusedDevices.drop(offer.id);
  else if (answers.some(isUnknownDevice)) refusedDevices.add(offer.id, { chatId, workerId: worker.id });
}

/** What became of the offer. Cloud's list lacks it once this person lost the project, so then it is asked directly. */
async function fateOf(account: Account, held: OutgoingHandoff, projects: readonly WatchedProject[], full: boolean) {
  const offer = offerOf(held, projects);
  const { projectId, offerId } = held;
  return offer || !offerId || !full ? offer : outcomeOf(account, { projectId, offerId });
}

/** Tells the worker about an offer whose creation it never heard of. False when the list was behind and it is over. */
async function tie(account: Account, chatId: string, offer: CloudHandoffOffer, { client }: Asked) {
  if (!isOpenOffer(await handoffsApi(account, offer.projectId).outcome(offer.id))) return false;
  await client.source.offerSent(chatId, offer.id);
  return true;
}

async function advance(
  account: Account,
  held: OutgoingHandoff,
  asked: Asked,
  offer: NonNullable<Outcome>,
  full: boolean,
) {
  const { source } = asked.client;
  const { chatId, chatDeleted } = held;
  if (offer === 'gone') return void (await source.release(chatId, held.offerId));
  rememberHolder(offer.id, asked.worker.id);
  if (!held.offerId && !(await tie(account, chatId, offer, asked))) return;
  if (isOpenOffer(offer)) {
    if (!chatDeleted) return serve(account, offer, chatId, asked, full);
    await handoffsApi(account, offer.projectId).withdraw(offer.id);
  }
  if (offer.status === 'completed' && !chatDeleted)
    rememberMove(chatId, await source.completed(chatId, offer.id), asked.worker.id);
  else await source.release(chatId, offer.id);
  holders.delete(offer.id);
  acceptedOffers.drop(offer.id);
  refusedDevices.drop(offer.id);
}

/** Moves every offer this worker still knows one step on. What fails is tried again next round. */
export async function advanceOutgoing(
  account: Account,
  projects: readonly WatchedProject[],
  asked: Asked,
  full: boolean,
) {
  await Promise.all(
    asked.held.outgoing.map(async (held) => {
      const offer = await fateOf(account, held, projects, full);
      if (!offer || account.signal.aborted) return;
      try {
        await advance(account, held, asked, offer, full);
      } catch (error) {
        if (error instanceof CloudError && error.status < 500)
          await refreshOffers(account, held.projectId).catch(() => undefined);
      }
    }),
  );
}
