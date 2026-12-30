/** Brings an accepted chat from its owner's worker to the chosen one. Every step can be repeated. */
import { CloudError } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudHandoffOffer, CloudHandoffsApi } from '@qlan-ro/mainframe-client-core/api/cloud-handoffs';
import type { Grant } from '@qlan-ro/mainframe-client-core/api/cloud-relay';
import type { HandoffArrival } from '@qlan-ro/mainframe-client-core/api/person-handoffs';
import { follow, pause } from './follow';
import type { HandoffClient } from './person-transfer';
import { ExplainedError } from './review-rules';

const RETRY_MS = 4000;
const POLL_MS = 1500;

export type Arrival = Extract<HandoffArrival, { state: 'arrived' }>;

interface Receiving {
  offer: CloudHandoffOffer;
  arrivals: HandoffClient['arrivals'];
  cloud: Pick<CloudHandoffsApi, 'relay'>;
  signal: AbortSignal;
  onStep: (step: 'waiting' | 'receiving') => void;
}

/** One use of a stream. The owner's worker has to be online, so this waits for it. */
async function openStream({ offer, arrivals, cloud, signal, onStep }: Receiving): Promise<Grant> {
  const { publicKey } = await arrivals.list();
  for (;;) {
    try {
      return await cloud.relay(offer.id, publicKey);
    } catch (error) {
      if (!(error instanceof CloudError) || error.code !== 'source_offline') throw error;
    }
    onStep('waiting');
    await pause(RETRY_MS, signal);
  }
}

const interrupted = (detail: string) =>
  new ExplainedError({ title: 'The session didn’t arrive', detail: `${detail} Try again.`.trim() });

export async function receiveChat(receiving: Receiving): Promise<Arrival> {
  const { offer, arrivals, signal, onStep } = receiving;
  let found = await arrivals.arrival(offer.id);
  if (!found || found.state === 'failed') found = await arrivals.receive(offer, await openStream(receiving));
  onStep('receiving');
  const settled = await follow<HandoffArrival | null>(found, {
    read: () => arrivals.arrival(offer.id),
    running: (arrival) => arrival?.state === 'receiving',
    every: POLL_MS,
    signal,
  });
  if (settled?.state === 'arrived') return settled;
  throw interrupted(settled?.state === 'failed' ? settled.error : '');
}
