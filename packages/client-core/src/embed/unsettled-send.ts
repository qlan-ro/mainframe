import { z } from 'zod';

export const embedSendKey = z.string().min(1).max(255);

/**
 * A send whose message is not settled yet. `id` names it for its whole life: the key the phone first sent it under.
 * `key` is its prompt's current idempotency key. `queued`: the daemon has it waiting. `refused`: the agent did not get it.
 */
export const embedUnsettledSend = z.object({
  id: embedSendKey,
  key: embedSendKey,
  state: z.enum(['sending', 'queued', 'refused', 'unknown']),
});
export type EmbedUnsettledSend = z.output<typeof embedUnsettledSend>;

/** Sends of an earlier page that the daemon had queued: the page reports on them like on its own. */
export const embedEarlierSends = z.array(embedUnsettledSend.pick({ id: true, key: true })).optional();
