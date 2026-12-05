import type { DisplayContent, DisplayMessage } from '@qlan-ro/mainframe-types';
import type { PendingSend } from '../store/pending-sends';

function userText(message: DisplayMessage): string {
  return message.content
    .filter((c): c is Extract<DisplayContent, { type: 'text' }> => c.type === 'text')
    .map((c) => c.text)
    .join('\n')
    .trim();
}

function imageParts(send: PendingSend): DisplayContent[] {
  return send.images.map((img) => ({ type: 'image', mediaType: img.mediaType, data: img.data }));
}

export interface MergedSends {
  messages: DisplayMessage[];
  /** Pending sends the transcript now carries, safe to drop from the store. */
  settledIds: string[];
}

/**
 * Show what the user just sent without waiting for the daemon's echo. A
 * pending send is matched one-to-one with the first new user message of the
 * same text: a queued echo (no attachments yet) borrows the pending images, a
 * transcript echo replaces the pending send, and an unmatched one is appended
 * as an optimistic message — so a send is on screen exactly once throughout.
 */
export function mergePendingSends(
  chatId: string,
  messages: readonly DisplayMessage[],
  pending: readonly PendingSend[],
): MergedSends {
  if (pending.length === 0) return { messages: [...messages], settledIds: [] };
  const echoes = matchEchoes(messages, pending);
  const grafts = new Map<string, DisplayContent[]>();
  const settledIds: string[] = [];
  const optimistic: DisplayMessage[] = [];

  for (const send of pending) {
    const echo = echoes.get(send.id);
    if (!echo) {
      const text = send.text.trim();
      optimistic.push({
        id: `pending:${send.id}`,
        chatId,
        type: 'user',
        content: [...(text ? [{ type: 'text' as const, text: send.text }] : []), ...imageParts(send)],
        timestamp: send.timestamp,
        metadata: { pending: true, sentWhileRunning: send.sentWhileRunning ?? false },
      });
    } else if (echo.metadata?.queued) {
      if (!echo.content.some((c) => c.type === 'image')) grafts.set(echo.id, imageParts(send));
    } else {
      settledIds.push(send.id);
    }
  }

  const merged = messages.map((m) => (grafts.has(m.id) ? { ...m, content: [...m.content, ...grafts.get(m.id)!] } : m));
  return { messages: [...merged, ...optimistic], settledIds };
}

/** Pairs each pending send, one-to-one and in send order, with the first new user message of the same text. */
function matchEchoes(
  messages: readonly DisplayMessage[],
  pending: readonly PendingSend[],
): Map<string, DisplayMessage> {
  const echoes = new Map<string, DisplayMessage>();
  const taken = new Set<string>();
  for (const send of pending) {
    const text = send.text.trim();
    const echo = messages.find(
      (m) => m.type === 'user' && !taken.has(m.id) && !send.baselineIds.includes(m.id) && userText(m) === text,
    );
    if (!echo) continue;
    taken.add(echo.id);
    echoes.set(send.id, echo);
  }
  return echoes;
}

/**
 * The pending send a queued message is the echo of, if any. A queued message the daemon is about to
 * drop (cancelled or edited) must take its pending send with it, or the send resurfaces as an
 * ordinary sent bubble once the queued echo is gone.
 */
export function pendingSendForMessage(
  messages: readonly DisplayMessage[],
  pending: readonly PendingSend[],
  messageId: string,
): PendingSend | undefined {
  const echoes = matchEchoes(messages, pending);
  return pending.find((send) => echoes.get(send.id)?.id === messageId);
}

/** Ids of the user messages on screen — the baseline a new send's echo must not be one of. */
export function userMessageIds(messages: readonly DisplayMessage[]): string[] {
  return messages.filter((m) => m.type === 'user').map((m) => m.id);
}
