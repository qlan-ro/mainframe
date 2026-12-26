/** The messages Mainframe held before there was an outbox. Read once: they move over, and the old key goes. */
import { write } from './disk';
import type { OutboxRecord, OutboxState } from './record';

const KEY = 'mf:held-queue';

interface HeldRow {
  messageId: string;
  content: string;
  attachmentIds?: string[];
  timestamp: string;
  daemon?: string;
  projectId?: string;
  claim?: { started?: true };
  refused?: string;
  unconfirmed?: true;
  idempotencyKey?: string;
}

function recordOf(chat: string, row: HeldRow, accountOf: (worker: string) => string): OutboxRecord {
  const { messageId, content: text, attachmentIds, timestamp, daemon: worker = 'local', projectId, refused } = row;
  const maybe = row.unconfirmed || row.claim?.started;
  const state: OutboxState = maybe ? 'uncertain' : refused === undefined ? 'returned' : 'failed';
  return {
    ...{ id: messageId, messageId, account: accountOf(worker), worker, chat, projectId, state, reason: refused },
    ...{ key: row.idempotencyKey ?? crypto.randomUUID(), at: Date.parse(timestamp), rev: 0, by: '', temporary: false },
    ...{ queued: true, message: { text, attachmentIds } },
    ...(maybe && { maybe }),
    ...(state === 'returned' && { stopped: true }),
  };
}

export function importHeldQueue(accountOf: (worker: string) => string): void {
  try {
    const json = localStorage.getItem(KEY);
    if (!json) return;
    const { byChat = {} } = (JSON.parse(json) as { state?: { byChat?: Record<string, HeldRow[]> } }).state ?? {};
    const moved = Object.entries(byChat).flatMap(([chat, rows]) =>
      rows.map((row) => write(recordOf(chat, row, accountOf))),
    );
    if (moved.every(({ unsaved }) => !unsaved)) localStorage.removeItem(KEY);
  } catch (error) {
    console.warn('[outbox] could not read the messages held before', error);
  }
}
