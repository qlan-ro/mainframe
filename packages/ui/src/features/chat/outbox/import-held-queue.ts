/** The messages Mainframe held before there was an outbox. Read once: they move over, and the old key goes. */
import { read, write } from './disk';
import { scope } from './scope';
import { thisWindow } from './windows';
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

function recordOf(chat: string, row: HeldRow): OutboxRecord {
  const { messageId, content: text, attachmentIds, timestamp, daemon: worker = 'local', projectId, refused } = row;
  const maybe = row.unconfirmed || row.claim?.started;
  const state: OutboxState = maybe ? 'uncertain' : refused === undefined ? 'returned' : 'failed';
  return {
    ...{
      id: messageId,
      messageId,
      account: scope(chat, 0, worker).account,
      worker,
      chat,
      projectId,
      state,
      reason: refused,
    },
    ...{
      key: row.idempotencyKey ?? crypto.randomUUID(),
      at: Date.parse(timestamp),
      by: thisWindow(),
      temporary: false,
    },
    ...{ queued: true, message: { text, attachmentIds } },
    ...(maybe && { maybe }),
    ...(state === 'returned' && { stopped: true }),
  };
}

const pending = new Set<string>();
type Legacy = { state: { byChat: Record<string, HeldRow[]> } };

export function forgetLegacy(id: string): boolean {
  if (!pending.has(id)) return true;
  try {
    const json = localStorage.getItem(KEY);
    if (json) {
      const store = JSON.parse(json) as Legacy;
      const { byChat } = store.state;
      for (const [chat, rows] of Object.entries(byChat)) byChat[chat] = rows.filter((row) => row.messageId !== id);
      if (Object.values(byChat).some((rows) => rows.length)) localStorage.setItem(KEY, JSON.stringify(store));
      else localStorage.removeItem(KEY);
    }
    pending.delete(id);
    return true;
  } catch {
    return false;
  }
}

export function importHeldQueue(remember: (r: OutboxRecord) => void) {
  try {
    const json = localStorage.getItem(KEY);
    if (!json) return;
    const { byChat } = (JSON.parse(json) as Legacy).state;
    for (const [chat, rows] of Object.entries(byChat))
      for (const row of rows) {
        const id = row.messageId;
        pending.add(id);
        const existing = read(id);
        if (existing && existing !== 'denied') {
          forgetLegacy(id);
          continue;
        }
        const r = write(recordOf(chat, row));
        remember(r);
        if (!r.unsaved) forgetLegacy(id);
      }
  } catch (error) {
    console.warn('[outbox] could not import held messages', error);
  }
}
