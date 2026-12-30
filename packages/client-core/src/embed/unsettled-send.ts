import { z } from 'zod';

export const embedSendKey = z.string().min(1).max(255);

/**
 * A send whose message is not settled yet. `id` names it for its whole life: the key the phone first sent it under.
 * `key` is its prompt's current idempotency key. `queued`: the daemon has it waiting. `refused`: the agent did not get it.
 * `delivered` is said only of a `returned` message: the daemon has it after all.
 */
export const embedUnsettledSend = z.object({
  id: embedSendKey,
  key: embedSendKey,
  state: z.enum(['sending', 'queued', 'refused', 'unknown', 'delivered']),
});
export type EmbedUnsettledSend = z.output<typeof embedUnsettledSend>;

/**
 * A send of an earlier page. The daemon had it queued, and the page reports on it like on its own; or it is
 * `returned`, back in the phone's composer, and the page reports on it only once the daemon shows it.
 */
const embedEarlierSend = embedUnsettledSend
  .pick({ id: true, key: true })
  .extend({ returned: z.literal(true).optional() });
export type EmbedEarlierSend = z.output<typeof embedEarlierSend>;
export const embedEarlierSends = z.array(embedEarlierSend).optional();
