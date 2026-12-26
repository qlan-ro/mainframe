/**
 * State → message-list projection.
 *
 * Mirrors react-opencode's `openCodeMessageProjection.ts`. The transcript
 * arrives already converted (`state.messages`, produced by the ACP session
 * plane through `convert-acp-item.ts`); pending and queued user messages
 * follow it. Only legacy daemons need the nearest-assistant running fallback.
 *
 * The identity-preserving native projection (`TranscriptProjector`,
 * `transcript-projector.ts`) is built on the pieces exported here.
 */
import type { QueuedMessageRef } from '@qlan-ro/mainframe-types';
import { normalizeRepository } from '../view-model/aui-bridge';
import type {
  TranscriptMessageLike,
  TranscriptMessageStatus,
} from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import { useUnsentMessages, type UnsentMessage } from '../composer/unsent/unsent-store';
import { describeSendError, sendRemedyOf } from './describe-send-error';
import type { ChatThreadState, PendingUserMessage } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import {
  projectLocalAttachments,
  type LocalAttachmentPreview,
} from '@qlan-ro/mainframe-client-core/controller/local-attachments';

// ---------------------------------------------------------------------------
// Pending message projection
// ---------------------------------------------------------------------------

/**
 * A user message as the projection builds it. It has no `status` field, so a
 * future re-introduction of `status` on user/system messages is a compile
 * error rather than the runtime throw ("status is only supported for assistant
 * messages") the normalizer raises for non-assistant roles.
 */
type ProjectedUserMessage = Omit<TranscriptMessageLike, 'role' | 'status' | 'id' | 'createdAt' | 'metadata'> & {
  readonly role: 'user';
  readonly id: string;
  readonly createdAt: Date;
  readonly metadata: { readonly custom: Record<string, unknown> };
};

function makeUserMessage(fields: Omit<ProjectedUserMessage, 'role'>): ProjectedUserMessage {
  return { role: 'user', ...fields };
}

function projectPendingMessage(pending: PendingUserMessage): ProjectedUserMessage {
  const local = projectLocalAttachments(pending.attachments ?? []);
  return makeUserMessage({
    id: `local:${pending.clientId}`,
    content: [{ type: 'text', text: pending.text }, ...local.imageParts],
    attachments: local.attachments,
    createdAt: new Date(pending.createdAt),
    metadata: {
      custom: {
        mainframe: {
          ...(local.attachmentPreviews && { attachmentPreviews: local.attachmentPreviews }),
          pending: true,
          ...(pending.sendMeta?.delivery === 'steer' && { steered: true }),
          clientId: pending.clientId,
          ...(pending.status === 'failed'
            ? {
                error: describeSendError(pending.error, { attachmentsRestored: pending.attachmentsRestored === true }),
                remedy: sendRemedyOf(pending.error),
                attachmentsRestored: pending.attachmentsRestored === true,
                ...(pending.deliveryUnknown && { deliveryUnknown: true }),
              }
            : {}),
        },
      },
    },
  });
}

// ---------------------------------------------------------------------------
// Steered-turn projection (D1): the encoder drops messages carrying `queued`
// metadata until the CLI picks them up. A steered one is already part of the
// conversation, so it renders here from `state.interactions.queued`; the rest
// of the queue is rows in the composer card (`composer/queue/`, C10).
// ---------------------------------------------------------------------------

function projectSteeredMessage(
  ref: QueuedMessageRef,
  previews: Readonly<Record<string, LocalAttachmentPreview>>,
): ProjectedUserMessage {
  const ids = ref.attachmentIds ?? [];
  const local = projectLocalAttachments(ids.flatMap((id) => (previews[id] ? [{ ...previews[id], id }] : [])));
  const placeholders = ids
    .filter((id) => !previews[id])
    .map((id) => ({
      id,
      type: 'file' as const,
      name: 'Attachment',
      content: [],
      status: { type: 'complete' as const },
    }));
  return makeUserMessage({
    id: ref.messageId,
    content: [{ type: 'text', text: ref.content }, ...local.imageParts],
    attachments: [...local.attachments, ...placeholders],
    createdAt: new Date(ref.timestamp),
    metadata: {
      custom: {
        mainframe: {
          queued: true,
          steered: true,
          ...(local.attachmentPreviews && { attachmentPreviews: local.attachmentPreviews }),
        },
      },
    },
  });
}

/**
 * Steered refs in FIFO order, skipping any whose `messageId` already appears
 * in the confirmed transcript — the window between the dequeue's create
 * frame and the next `queue_state` snapshot, which would otherwise render
 * the same turn twice.
 */
function projectSteeredMessages(state: ChatThreadState, serverMessageIds: ReadonlySet<string>): ProjectedUserMessage[] {
  return Object.values(state.interactions.queued)
    .filter((ref) => ref.steered === true && !serverMessageIds.has(ref.messageId))
    .sort((a, b) => a.timestamp.localeCompare(b.timestamp))
    .map((ref) => projectSteeredMessage(ref, state.queuedAttachmentPreviews));
}

/**
 * What `stampServerStatuses` and `projectTrailingMessages` read of the thread state besides the
 * messages themselves, in a fixed order: a projection of the same messages is the same projection
 * while each of these is the same object. Keep it in step with those two functions.
 */
export function projectionInputs(state: ChatThreadState): readonly unknown[] {
  return [
    state.messages,
    state.authoritativeItemStreaming,
    state.runState,
    state.pendingUserMessages,
    state.interactions.queued,
    state.queuedAttachmentPreviews,
    unsentNow(),
  ];
}

/** What the message box keeps of the sends, the failed ones as rows of its own. */
export const unsentNow = (): readonly UnsentMessage[] => useUnsentMessages.getState().entries;

/**
 * A send that a queue row, the transcript or, once its row says it failed, the message box already shows. A failed
 * one without such a row (the phone, an editor review) keeps its bubble: nothing else offers its text back.
 */
function shownElsewhere(
  pending: PendingUserMessage,
  unsent: readonly UnsentMessage[],
  ...shown: ReadonlySet<string>[]
): boolean {
  if (pending.status === 'failed') return unsent.some(({ id, failure }) => failure && id === pending.unsentId);
  if (pending.status !== 'pending') return false;
  const { messageId } = pending;
  return pending.queueing === true || (messageId !== undefined && shown.some((ids) => ids.has(messageId)));
}

/**
 * Everything that follows the confirmed transcript: steered turns (D1), then
 * the pending (optimistic) sends sorted by createdAt — always "newest", sent
 * just now; a reconciled pending no longer appears here.
 */
export function projectTrailingMessages(
  state: ChatThreadState,
  serverMessageIds: ReadonlySet<string>,
  unsent = unsentNow(),
): ProjectedUserMessage[] {
  const steered = projectSteeredMessages(state, serverMessageIds);
  const steeredIds = new Set(steered.map(({ id }) => id));
  const pending = Object.values(state.pendingUserMessages)
    .filter((p): p is PendingUserMessage => p != null && !shownElsewhere(p, unsent, serverMessageIds, steeredIds))
    .sort((a, b) => a.createdAt - b.createdAt)
    .map(projectPendingMessage);
  return [...steered, ...pending];
}

// ---------------------------------------------------------------------------
// Server-message status stamps
// ---------------------------------------------------------------------------

type AssistantStatus = TranscriptMessageStatus;

const COMPLETE_STATUS: AssistantStatus = Object.freeze({ type: 'complete', reason: 'unknown' });
const RUNNING_STATUS: AssistantStatus = Object.freeze({ type: 'running' });

/**
 * Keeps one stamped variant per (like, status) so re-projecting an unchanged
 * like yields the same object — a fresh spread per projection would defeat
 * every identity-based cache downstream of it.
 */
export class StatusStampCache {
  private readonly stamped = new WeakMap<
    TranscriptMessageLike,
    Partial<Record<AssistantStatus['type'], TranscriptMessageLike>>
  >();

  stamp(like: TranscriptMessageLike, status: AssistantStatus): TranscriptMessageLike {
    const variants = this.stamped.get(like) ?? {};
    const existing = variants[status.type];
    if (existing) return existing;
    const stamped: TranscriptMessageLike = { ...like, status };
    variants[status.type] = stamped;
    this.stamped.set(like, variants);
    return stamped;
  }
}

/**
 * Message-level status for the confirmed transcript. With authoritative item
 * streaming every assistant message without its own status is complete; a
 * legacy daemon instead gets the nearest assistant message stamped running
 * while the turn runs (`cancelling` counts), unless one already carries its
 * own `running` status (D6 — never second-guessed).
 */
export function stampServerStatuses(
  messages: readonly TranscriptMessageLike[],
  state: ChatThreadState,
  cache: StatusStampCache = new StatusStampCache(),
): TranscriptMessageLike[] {
  if (state.authoritativeItemStreaming) {
    return messages.map((message) =>
      message.role === 'assistant' && message.status === undefined ? cache.stamp(message, COMPLETE_STATUS) : message,
    );
  }
  const running = state.runState.type === 'running' || state.runState.type === 'cancelling';
  const alreadyRunning = messages.some((message) => message.role === 'assistant' && message.status?.type === 'running');
  const stamped = [...messages];
  if (running && !alreadyRunning) {
    for (let index = stamped.length - 1; index >= 0; index--) {
      const message = stamped[index]!;
      if (message.role === 'assistant') {
        stamped[index] = cache.stamp(message, RUNNING_STATUS);
        break;
      }
    }
  }
  return stamped;
}

// ---------------------------------------------------------------------------
// Projection entry
// ---------------------------------------------------------------------------

/** The status-stamped transcript followed by the trailing turns, not yet normalized. */
export function projectChatThreadMessages(state: ChatThreadState): TranscriptMessageLike[] {
  const serverMessages = stampServerStatuses(state.messages, state);
  const serverMessageIds = new Set(serverMessages.flatMap((m) => (m.id === undefined ? [] : [m.id])));
  return [...serverMessages, ...projectTrailingMessages(state, serverMessageIds)];
}

/** One-shot repository with no identity cache — the mounted runtime uses `TranscriptProjector` instead. */
export function projectChatThreadRepository(state: ChatThreadState): ReturnType<typeof normalizeRepository> {
  return normalizeRepository(projectChatThreadMessages(state));
}
