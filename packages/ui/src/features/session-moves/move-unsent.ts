/** What was written for the original and never sent goes to the chat that stands for it now, from its box and its rows. */
import { moveOutboxRecords } from '../chat/outbox/move-records';
import { moveParkedDraft, type ParkedAt } from '../chat/runtime/draft-stash';
import { workerLabel } from '../projects/placement/worker-client';
import { fixedWorker } from './fixed-worker';

export async function moveUnsent(from: ParkedAt, to: ParkedAt, moveId?: string, owner?: string): Promise<void> {
  await moveOutboxRecords(
    from,
    to,
    (chatId, id) => fixedWorker({ id: from.workerId, label: workerLabel(from.workerId) }).attachment(chatId, id),
    moveId,
    owner,
  );
  moveParkedDraft(from, to);
}
