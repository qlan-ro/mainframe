/**
 * Optimistic sends: the pending bubble a send shows until its outcome. An inserted send leaves by the
 * `messageId` its `session/prompt` answer names (`inserted-sends.ts`), never by its text.
 */
import type { PromptSendMeta } from '@qlan-ro/mainframe-types';
import type { ChatThreadState, PendingUserMessage } from './chat-thread-state';
import type { LocalAttachmentPreview } from './local-attachments';

let localIdCounter = 0;

export function createLocalId(prefix: string): string {
  localIdCounter += 1;
  return `${prefix}_${Date.now().toString(36)}${localIdCounter.toString(36)}`;
}

/**
 * Build the optimistic pending user-message for a send. `sendMeta` is what a
 * retry must re-carry (a steer's delivery); `attachments` are the
 * composer's bytes, previewed until the daemon's echo replaces the pending.
 */
export function buildPendingMessage(
  chatId: string,
  text: string,
  sendMeta: PromptSendMeta = {},
  attachments: readonly LocalAttachmentPreview[] = [],
): PendingUserMessage {
  return {
    clientId: createLocalId('local'),
    chatId,
    text,
    createdAt: Date.now(),
    status: 'pending',
    ...(Object.keys(sendMeta).length > 0 ? { sendMeta } : {}),
    ...(attachments.length > 0 ? { attachments: [...attachments] } : {}),
  };
}

// ---------------------------------------------------------------------------
// Optimistic-pending reducer slice (delegated to by reduceChatThreadState)
// ---------------------------------------------------------------------------

export type LocalMessageEvent =
  | { type: 'local.message.queued'; pending: PendingUserMessage }
  | { type: 'local.message.uploaded'; clientId: string; attachmentIds: readonly string[] }
  | { type: 'local.message.keyed'; clientId: string; messageId: string }
  | { type: 'local.message.inserted'; clientId: string }
  | { type: 'local.message.reconciled'; clientId: string }
  | {
      type: 'local.message.failed';
      clientId: string;
      error: unknown;
      stage?: 'upload' | 'send';
      /** Fallback source when the pending was already removed from state (e.g. a race with a correct reconcile) — the failure indicator must still render (R3.3). */
      pending?: PendingUserMessage;
      /** The prompt was written and nothing ruled out that the agent has it. */
      deliveryUnknown?: boolean;
    }
  /** A queued send's previews, keyed by daemon attachment id, for its queue ref to render. */
  | { type: 'local.attachments.queued'; previews: Record<string, LocalAttachmentPreview> };

function patchPending(state: ChatThreadState, clientId: string, patch: Partial<PendingUserMessage>): ChatThreadState {
  const pending = state.pendingUserMessages[clientId];
  if (!pending) return state;
  return { ...state, pendingUserMessages: { ...state.pendingUserMessages, [clientId]: { ...pending, ...patch } } };
}

function removePending(state: ChatThreadState, clientId: string): ChatThreadState {
  if (!(clientId in state.pendingUserMessages)) return state;
  const pendingUserMessages = { ...state.pendingUserMessages };
  delete pendingUserMessages[clientId];
  return { ...state, pendingUserMessages };
}

export function reduceLocalMessageEvent(state: ChatThreadState, event: LocalMessageEvent): ChatThreadState {
  switch (event.type) {
    case 'local.message.queued':
      return {
        ...state,
        pendingUserMessages: {
          ...state.pendingUserMessages,
          [event.pending.clientId]: event.pending,
        },
      };

    case 'local.message.uploaded':
      return patchPending(state, event.clientId, { attachmentIds: event.attachmentIds });

    case 'local.message.keyed':
      return patchPending(state, event.clientId, { messageId: event.messageId });

    case 'local.message.inserted':
      return patchPending(state, event.clientId, { inserted: true });

    case 'local.message.reconciled':
      return removePending(state, event.clientId);

    case 'local.message.failed': {
      const current = state.pendingUserMessages[event.clientId] ?? event.pending;
      if (!current) return state;
      return {
        ...state,
        pendingUserMessages: {
          ...state.pendingUserMessages,
          [event.clientId]: {
            ...current,
            status: 'failed',
            error: event.error,
            stage: event.stage,
            // An earlier attempt that may be in stays so, whatever a later one says.
            ...((event.deliveryUnknown || current.deliveryUnknown) && { deliveryUnknown: true as const }),
          },
        },
        // A failed send ends only the run it assumed: a turn the daemon confirmed goes on.
        ...(!state.run?.confirmed && { runState: { type: 'error', error: event.error }, run: null }),
      };
    }

    case 'local.attachments.queued':
      return Object.keys(event.previews).length === 0
        ? state
        : { ...state, queuedAttachmentPreviews: { ...state.queuedAttachmentPreviews, ...event.previews } };
  }
}
