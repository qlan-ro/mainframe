/** Has the sender's worker make an accepted chat ready to send, as it is by then. */
import { ApiRequestError } from '@qlan-ro/mainframe-client-core/api/http';
import type { CloudHandoffOffer, HandoffReadiness } from '@qlan-ro/mainframe-client-core/api/cloud-handoffs';
import type { HandoffPrepared } from '@qlan-ro/mainframe-client-core/api/person-handoffs';
import { acceptedOffers } from './accepted-offers';
import type { Asked } from './known-workers';

/** A round goes on after this, so Cloud keeps hearing that the worker is online. */
const PATIENCE_MS = 3000;
const running = new Map<string, Promise<void>>();

const refused = (error: ApiRequestError): HandoffPrepared => ({
  state: 'blocked',
  by: 'other',
  code: error.code ?? null,
  message: error.message,
});

async function ask(offerId: string, chatId: string, { worker, client }: Asked) {
  const prepared = await client.source.prepare(chatId, offerId).catch((error: unknown) => {
    if (error instanceof ApiRequestError) return refused(error);
    throw error;
  });
  acceptedOffers.set(offerId, { chatId, workerId: worker.id, prepared });
}

function start(offerId: string, chatId: string, asked: Asked) {
  const known = running.get(offerId);
  if (known) return known;
  const task = ask(offerId, chatId, asked)
    .catch(() => undefined)
    .finally(() => running.delete(offerId));
  running.set(offerId, task);
  return task;
}

function atMost(task: Promise<void>, ms: number) {
  let timer: ReturnType<typeof setTimeout>;
  const patience = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, ms);
  });
  return Promise.race([task, patience]).finally(() => clearTimeout(timer));
}

/** A busy chat is asked about every round, any other trouble only in a `full` one: that asks the Git remote too. */
function isSettled(offerId: string, full: boolean) {
  const known = acceptedOffers.of(offerId);
  return !full && !!known && (known.state === 'ready' || known.by !== 'busy');
}

export async function readiness(
  { id, status }: CloudHandoffOffer,
  chatId: string,
  asked: Asked,
  full: boolean,
): Promise<HandoffReadiness> {
  if (status !== 'accepted') return 'waiting';
  if (!isSettled(id, full)) await atMost(start(id, chatId, asked), PATIENCE_MS);
  const known = acceptedOffers.of(id);
  if (!known) return 'waiting';
  return known.state === 'ready' ? 'ready' : known.by;
}
