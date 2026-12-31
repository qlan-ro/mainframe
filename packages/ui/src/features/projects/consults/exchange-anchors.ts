/**
 * Where a session's bot exchanges sit in its transcript and in what order. The
 * worker keeps the place of the consults it runs for its own sessions; a bot on
 * another worker, a shared bot and an approved handoff leave it only here.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { guardedStorage } from '@/lib/guarded-storage';
import { homeKey, type HomeRef } from '../placement/consult-links';

/** The chat a message from Home went to. */
export interface SentTo {
  chatId: string;
  name: string;
  /** Since when that chat was unread already. */
  unreadAt?: string;
}

export interface ExchangeAnchor {
  /** The last message there was when the question went out. */
  messageId?: string;
  sentAt: number;
  to?: SentTo;
}

export type SessionAnchors = Record<string, ExchangeAnchor>;

export const useExchangeAnchors = create<{ bySession: Record<string, SessionAnchors> }>()(
  persist(() => ({ bySession: {} }), { name: 'mf-bot-exchanges', storage: guardedStorage() }),
);

export function recordAnchor(session: HomeRef, exchange: string, messageId?: string, to?: SentTo): void {
  const key = homeKey(session);
  useExchangeAnchors.setState(({ bySession }) => ({
    bySession: { ...bySession, [key]: { ...bySession[key], [exchange]: { messageId, sentAt: Date.now(), to } } },
  }));
}

/** Oldest first; exchanges this device didn't send keep the worker's order, before the ones it did. */
export function inOrder<T extends { messageId?: string }>(
  newestFirst: readonly T[],
  anchors: SessionAnchors | undefined,
  keyOf: (row: T) => string,
): T[] {
  const at = (row: T) => anchors?.[keyOf(row)]?.sentAt ?? 0;
  return [...newestFirst]
    .reverse()
    .sort((a, b) => at(a) - at(b))
    .map((row) => ({ ...row, messageId: row.messageId ?? anchors?.[keyOf(row)]?.messageId }));
}
