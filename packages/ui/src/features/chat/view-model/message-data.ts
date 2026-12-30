'use client';

/**
 * The ONE module transcript components read message data through.
 *
 * A row is mounted inside assistant-ui's message scope (the list renders through `MessageByIndex`
 * and `ThreadPrimitive.Messages`), so the data still comes out of its store today; every read
 * returns Mainframe's own types (`transcript-message.ts`) via the bridge. Moving the transcript off
 * the store is then a change to this file, not to every row.
 *
 * Selectors run inside the store's own selector, so a row re-renders only when what it selects
 * changes. Return primitives or objects the store already holds: a fresh array or object per call
 * loops the store's `getSnapshot`.
 */
import { useAui, useAuiState } from '@assistant-ui/react';
import { fromAuiMessage, fromAuiMessages } from './aui-bridge';
import type { MainframeMessageMeta } from '@qlan-ro/mainframe-client-core/transcript/view-model/message-meta';
import {
  messageMeta,
  type TranscriptMessage,
} from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';

const EMPTY_META: MainframeMessageMeta = Object.freeze({});

/** The id of the message this row is mounted for. */
export function useMessageId(): string {
  return useAuiState((s) => s.message.id);
}

/** The message this row is mounted for, read when asked, without subscribing to it. */
export function useMessageReader(): () => TranscriptMessage {
  const aui = useAui();
  return () => fromAuiMessage(aui.message.getState());
}

/** Something read off the message this row is mounted for. */
export function useMessageSelector<T>(select: (message: TranscriptMessage) => T): T {
  return useAuiState((s) => select(fromAuiMessage(s.message)));
}

/**
 * Whether this row's message is still being written: its own status says running, or the thread
 * runs and it is the last message. Always false when `enabled` is false (the action bar passes
 * false for the user's own message).
 */
export function useIsMessageRunning(enabled: boolean): boolean {
  return useAuiState(
    (s) => enabled && (s.message.status?.type === 'running' || (s.thread.isRunning && s.message.isLast)),
  );
}

/** The message's mainframe metadata as one typed, stable object. */
export function useMainframeMeta(): MainframeMessageMeta {
  return useAuiState((s) => messageMeta(fromAuiMessage(s.message)) ?? EMPTY_META);
}

/** Something read off the thread's whole message list (the window the list shows). */
export function useThreadMessagesSelector<T>(select: (messages: readonly TranscriptMessage[]) => T): T {
  return useAuiState((s) => select(fromAuiMessages(s.thread.messages)));
}

/** Something read off the message after this row's, or off nothing at the end of the list. */
export function useNextMessageSelector<T>(select: (next: TranscriptMessage | undefined) => T): T {
  return useAuiState((s) => select(fromAuiMessages(s.thread.messages)[s.message.index + 1]));
}

/** The thread's messages: a stable array, replaced when the list changes. */
export function useThreadMessages(): readonly TranscriptMessage[] {
  return useAuiState((s) => fromAuiMessages(s.thread.messages));
}

export function useThreadMessagesReader(): () => readonly TranscriptMessage[] {
  const { thread } = useAui();
  return () => fromAuiMessages(thread.getState().messages);
}
