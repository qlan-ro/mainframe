/**
 * The sender's side while an offer is out. The worker with the files gives them to whoever Cloud says is
 * waiting, and drops them or makes the original read-only once the offer is over.
 */
import { CloudError } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudHandoffOffer } from '@qlan-ro/mainframe-client-core/api/cloud-handoffs';
import type { OutgoingHandoff } from '@qlan-ro/mainframe-client-core/api/person-handoffs';
import type { Account } from '../cloud/account';
import { RelayRefused } from '../cloud/relay-device';
import type { Asked } from './known-workers';
import { outcomeOf, type Outcome } from './offer-outcome';
import { handoffsApi, isOpenOffer, knownOffer, refreshOffers, sentOffers, type WatchedProject } from './offers';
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
async function serve(account: Account, offer: CloudHandoffOffer, chatId: string, { worker, client, held }: Asked) {
  const grants = await handoffsApi(account, offer.projectId).source(offer.id, held.publicKey);
  const current = grants.length ? await accepted(account, offer) : undefined;
  if (!current) return;
  const answers = await Promise.allSettled(grants.map((grant) => client.source.serve(chatId, current, grant)));
  if (answers.some(({ status }) => status === 'fulfilled')) refusedDevices.drop(offer.id);
  else if (answers.some(isUnknownDevice)) refusedDevices.add(offer.id, { chatId, workerId: worker.id });
}

/** What became of the offer. Cloud's list lacks it once this person lost the project, so then it is asked directly. */
async function fateOf(account: Account, held: OutgoingHandoff, projects: readonly WatchedProject[], full: boolean) {
  const offer = offerOf(held, projects);
  const { projectId, offerId } = held;
  return offer || !offerId || !full ? offer : outcomeOf(account, { projectId, offerId });
}

async function advance(account: Account, held: OutgoingHandoff, asked: Asked, offer: NonNullable<Outcome>) {
  const { source } = asked.client;
  const { chatId, chatDeleted } = held;
  if (offer === 'gone') return void (await source.release(chatId, held.offerId));
  rememberHolder(offer.id, asked.worker.id);
  if (!held.offerId) await source.offerSent(chatId, offer.id);
  if (isOpenOffer(offer)) {
    if (!chatDeleted) return serve(account, offer, chatId, asked);
    await handoffsApi(account, offer.projectId).withdraw(offer.id);
  }
  if (offer.status === 'completed' && !chatDeleted)
    rememberMove(chatId, await source.completed(chatId, offer.id), asked.worker.id);
  else await source.release(chatId, offer.id);
  holders.delete(offer.id);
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
        await advance(account, held, asked, offer);
      } catch (error) {
        if (error instanceof CloudError && error.status < 500)
          await refreshOffers(account, held.projectId).catch(() => undefined);
      }
    }),
  );
}
