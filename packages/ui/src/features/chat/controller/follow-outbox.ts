/** Between a chat and its records: what its transcript and queue prove, and the bubble of a send that is settled. */
import { useOutbox, getRecord, recordsOf } from '../outbox/outbox';
import { saw } from '../outbox/reconcile';
import { isLeftInQueue } from '../outbox/record';
import type { ChatActionHost } from './chat-actions';

export function followOutbox(host: ChatActionHost, subscribeState: (listener: () => void) => () => void): () => void {
  let queueSeen: unknown;
  let transcriptSeen = '';
  const report = (what: Promise<void>) =>
    void what.catch((error: unknown) => console.warn('[outbox] could not match the conversation', error));
  const compare = () => {
    const chat = host.getDaemonId();
    const { messages, interactions, pendingUserMessages } = host.getState();
    for (const { clientId, status } of Object.values(pendingUserMessages)) {
      const record = getRecord(clientId);
      if (status === 'failed' && (!record || isLeftInQueue(record)))
        host.dispatch({ type: 'local.message.reconciled', clientId });
    }
    // An unchanged snapshot can be older than what the daemon has said since.
    const newQueue = interactions.queued !== queueSeen;
    queueSeen = interactions.queued;
    const records = recordsOf(chat);
    if (records.length === 0) return;
    const states = records.map(({ id, state }) => id + state).join();
    const seen = [states, messages.length, messages[0]?.id, messages[messages.length - 1]?.id].join();
    if (seen !== transcriptSeen) {
      transcriptSeen = seen;
      report(saw(chat, new Set(messages.flatMap(({ id }) => id ?? [])), 'transcript'));
    }
    if (newQueue)
      report(saw(chat, new Set(Object.values(interactions.queued).map(({ messageId }) => messageId)), 'queue'));
  };
  const stops = [subscribeState(compare), useOutbox.subscribe(compare)];
  return () => stops.forEach((stop) => stop());
}
