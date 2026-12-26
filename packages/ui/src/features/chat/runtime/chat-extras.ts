'use client';

import type { HistorySearchResult } from '@qlan-ro/mainframe-types';

/**
 * The chat runtime's `extras` contract and its consumer hooks — the surface
 * gates, markers, composer toolbar, session panel, and skills read through
 * `useAuiState(s => s.thread.extras)`. Split from `use-chat-thread-runtime.ts`
 * along the producer/consumer seam: that module builds the runtime (and is
 * imported exactly twice), this one is what the rest of the app imports.
 *
 * `extras` carries all non-message state + action callbacks. No separate
 * store — the controller's reducer state is the sole source.
 */
import { useAuiState } from '@assistant-ui/react';
import { useRef } from 'react';
import type { Chat, ControlResponse, PromptRemedy, QueuedMessageRef } from '@qlan-ro/mainframe-types';
import type { QueueTakeBack } from '@/lib/api/chats';
import type { AcpChatController } from '../controller/acp-chat-controller';
import type { ChatThreadState, ChatPermissionEntry } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';

const symbolMfExtras = Symbol('mainframe-chat-extras');

export interface ChatRuntimeExtras {
  readonly [symbolMfExtras]: true;
  /**
   * The reducer state minus transcript churn: `useChatExtrasState` holds the
   * last snapshot whose non-`messages` fields changed, so a streamed chunk
   * never re-renders the composer, gates, or session panel. Read the
   * transcript through assistant-ui's thread state, never `state.messages`.
   */
  readonly state: ChatThreadState;
  readonly permissions: Readonly<Record<string, ChatPermissionEntry>>;
  readonly queued: Readonly<Record<string, QueuedMessageRef>>;
  readonly port: number;
  readonly reconcileModelResponse: (
    chatId: string,
    request: () => Promise<Chat | undefined>,
    onAccepted?: () => void,
  ) => Promise<void>;
  readonly loadEarlier?: (untilItemId?: string) => Promise<boolean>;
  /** Scrolling down from a window around a jump target. */
  readonly loadLater?: () => Promise<boolean>;
  readonly returnToTail?: () => void;
  readonly trimToNewestPage?: (mayStartAt?: (messageId: string) => boolean) => void;
  readonly searchHistory?: (query: string) => Promise<HistorySearchResult>;
  readonly canSearchHistory?: boolean;
  readonly cancel: () => Promise<void>;
  readonly replyToPermission: (response: ControlResponse, selectedOptionId?: string) => Promise<void>;
  readonly cancelQueued: (messageId: string) => Promise<boolean>;
  /** Take a queued message back for its text. */
  readonly takeQueued: (messageId: string) => Promise<QueueTakeBack>;
  /** After a Stop: mark what is still queued for the field. */
  readonly holdParked: () => Promise<void>;
  /** These messages reached the daemon: drop their failed copies. */
  readonly reconcileKnown: (messageIds: ReadonlySet<string>) => Promise<void>;
  /** Send a message a Stop held back (C10). */
  readonly sendHeld: (messageId: string) => Promise<void>;
  /** Resume a paused queue (C10). */
  readonly resumeQueue: () => Promise<void>;
  /** Send the clicked head of a queue held by the provider's work now (C10). */
  readonly sendQueueNow: (messageId: string) => Promise<void>;
  readonly editQueued: (messageId: string, content: string) => Promise<void>;
  /** Re-send a failed optimistic user message (the "Failed to send" indicator),
   *  applying the failure's `remedy` (Unarchive) first when given. */
  readonly retryMessage: (clientId: string, remedy?: PromptRemedy) => Promise<void>;
  /** Take the failed bubble of a draft's first message off the transcript. */
  readonly dropFailedMessage: (clientId: string) => void;
  /** Re-run the history load — used to retry after `state.loadState.type === 'error'`. */
  readonly retry: () => Promise<void>;
  readonly retrySegmentHistory: (segmentId: string) => Promise<void>;
}

function isChatRuntimeExtras(extras: unknown): extras is ChatRuntimeExtras {
  return typeof extras === 'object' && extras != null && symbolMfExtras in extras;
}

/**
 * The one place extras are assembled — shared by the native runtime hook and
 * the workspace tabs' mount so `useChatExtras()` consumers behave identically
 * in a tab. Lives here because the brand symbol is module-private on purpose.
 */
export function buildChatExtras(
  controller: AcpChatController,
  port: number,
  state: ChatThreadState,
): ChatRuntimeExtras {
  return {
    [symbolMfExtras]: true as const,
    state,
    permissions: state.interactions.permissions,
    queued: state.interactions.queued,
    port,
    reconcileModelResponse: (chatId, request, onAccepted) =>
      controller.reconcileModelResponse(chatId, request, onAccepted),
    loadEarlier: (target) => controller.loadEarlier(target),
    loadLater: () => controller.loadLater(),
    returnToTail: () => controller.returnToTail(),
    trimToNewestPage: (mayStartAt) => controller.trimToNewestPage(mayStartAt),
    searchHistory: (query) => controller.searchHistory(query),
    canSearchHistory: controller.canSearchHistory,
    cancel: () => controller.cancel(),
    replyToPermission: (response, selectedOptionId) => controller.replyToPermission(response, selectedOptionId),
    sendHeld: async (messageId) => void (await controller.sendHeld(messageId)),
    resumeQueue: () => controller.resumeQueue(),
    sendQueueNow: (messageId) => controller.sendQueueNow(messageId),
    cancelQueued: (messageId) => controller.cancelQueued(messageId),
    takeQueued: controller.takeQueued,
    holdParked: controller.holdParked,
    reconcileKnown: controller.reconcileKnown,
    editQueued: (messageId, content) => controller.editQueued(messageId, content),
    retryMessage: (clientId, remedy) => controller.retryMessage(clientId, remedy),
    dropFailedMessage: (clientId) => controller.dropFailedMessage(clientId),
    retry: () => controller.refresh(),
    retrySegmentHistory: (segmentId) => controller.retrySegmentHistory(segmentId),
  };
}

function sameExceptMessages(a: ChatThreadState, b: ChatThreadState): boolean {
  const keys = Object.keys(b) as Array<keyof ChatThreadState>;
  if (keys.length !== Object.keys(a).length) return false;
  for (const key of keys) {
    if (key === 'messages' || key === 'windowMessages') continue;
    if (!Object.is(a[key], b[key])) return false;
  }
  return true;
}

/**
 * The state snapshot `extras` is built from: identity-stable across updates
 * that only replaced `messages` (every streamed chunk), fresh as soon as any
 * other field moves. Every `useChatExtras()` consumer — the composer
 * toolbar, the gate mount, the session panel, the skills provider — re-renders
 * with `extras`, and none of them read the transcript through it.
 *
 * The ref is assigned during render on purpose: the held value is a pure
 * function of the latest `state`, so a discarded concurrent render can only
 * ever write what the committed one writes too.
 */
export function useChatExtrasState(state: ChatThreadState): ChatThreadState {
  const held = useRef(state);
  if (held.current !== state && !sameExceptMessages(held.current, state)) held.current = state;
  return held.current;
}

/**
 * Whether the turn runs, as the daemon's `state_update` says. A turn that waits on the user
 * (`requires_action`) reads as not running while its gate shows; `isTurnOpen` counts it. A gate
 * of background work leaves the turn running.
 */
export function isRunningFromState({ runState }: ChatThreadState): boolean {
  if (runState.type === 'running') return runState.waiting !== true;
  return runState.type === 'cancelling';
}

/** Whether there is a turn for Stop to end: running, waiting on the user, or winding down. */
export function isTurnOpen({ runState }: ChatThreadState): boolean {
  return runState.type === 'running' || runState.type === 'cancelling';
}

// ---------------------------------------------------------------------------
// Public convenience hooks (mirror useOpenCode* hooks in react-opencode)
// ---------------------------------------------------------------------------

/** Read full extras from any component inside the chat runtime tree. */
export function useChatExtras(): ChatRuntimeExtras | undefined {
  return useAuiState((s: { thread: { extras: unknown } }) =>
    isChatRuntimeExtras(s.thread.extras) ? s.thread.extras : undefined,
  );
}

/**
 * One slice of extras: the caller re-renders only when `select`'s result
 * changes (Object.is), not on every extras move. For hosts that read a field
 * or two — the active identity, the skills provider, the transcript. `select`
 * must return a primitive or a reference already held in extras.
 */
export function useChatExtrasSelector<T>(select: (extras: ChatRuntimeExtras | undefined) => T): T {
  return useAuiState((s: { thread: { extras: unknown } }) =>
    select(isChatRuntimeExtras(s.thread.extras) ? s.thread.extras : undefined),
  );
}
