import { requestConfirm } from '@/lib/confirm-bridge';
import { rowOf } from './row-element';
import type { SessionItem } from '../view-model/chat-to-thread-custom';
import { archiveStopsWork } from '@qlan-ro/mainframe-client-core/sessions/view-model/archive-decision';

/** The daemon names a chat from its first message, and the CLI gives it an id once that arrives. */
function holdsMessages({ title, custom }: SessionItem): boolean {
  return !!(title || custom.vendorSessionId || custom.lastAnswer || custom.failedAt || custom.sideChatId);
}

function whatGoes({ custom }: SessionItem): string {
  const parts = ['messages', 'attachments'];
  if (custom.sideChatId) parts.push('side chat');
  if (custom.noProject) parts.push('the files in its own folder');
  return `Its ${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]} are deleted for good.`;
}

/** Asks before a temporary session goes, unless it is empty and idle. True when it may go. `workerId` names a worker other than the active one. */
export async function confirmDiscardSession(item: SessionItem, workerId?: string): Promise<boolean> {
  const busy = archiveStopsWork(item);
  if (!busy && !holdsMessages(item)) return true;
  return requestConfirm({
    worker: workerId ? null : undefined,
    title: 'Discard this session?',
    name: item.title,
    anchor: rowOf(item.id),
    body: (busy ? 'Discarding stops this session and its background tasks. ' : '') + whatGoes(item),
    confirmLabel: 'Discard',
    destructive: true,
    testid: 'sessions-discard-confirm',
  });
}
