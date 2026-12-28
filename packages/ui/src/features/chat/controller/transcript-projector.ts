/**
 * `ChatThreadState` → the normalized `TranscriptMessage[]` the transcript reads
 * (and, through the bridge, the repository assistant-ui's store imports), with
 * identity preserved across projections.
 *
 * The turn model and the rows memoize per message and per part on object
 * identity (`TurnCache`), and so does assistant-ui's store: a message whose
 * object is the same as last time costs nothing, and a tool-call part whose
 * object is the same keeps its card untouched. Normalization builds fresh
 * objects on every call, so projecting the whole state anew on each frame —
 * the previous shape — re-rendered every text part and every tool card in
 * the transcript for each streamed chunk. This projector keeps three caches:
 *  - like → normalized message (a `WeakMap`, so an unchanged converted
 *    message — `TranscriptConverter` keeps those stable — maps to one
 *    normalized object for its lifetime);
 *  - like → its status-stamped variant (`project-messages.ts`'s running /
 *    complete stamps), so stamping doesn't defeat the first cache;
 *  - the previous projection by id, so a message that DID change (the
 *    streaming one) still reuses the native tool-call parts whose source
 *    parts are identical — only the growing text part is new.
 *
 * One instance per mounted thread (the runtime hook / zone owns it);
 * `project-messages.ts`'s one-shot `projectChatThreadRepository` stays for
 * callers that project a state once.
 */
import { normalizeMessage, toAuiRepository } from '../view-model/aui-bridge';
import type {
  TranscriptMessage,
  TranscriptMessageLike,
  TranscriptToolCallPart,
} from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import type { ChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { StatusStampCache, projectTrailingMessages, unsentNow, stampServerStatuses } from './project-messages';

interface Projected {
  readonly like: TranscriptMessageLike;
  readonly message: TranscriptMessage;
}

function toolCallsById<T extends { type: string }>(parts: readonly T[] | string): Map<string, T> {
  const byId = new Map<string, T>();
  if (typeof parts === 'string') return byId;
  for (const part of parts) {
    if (part.type === 'tool-call') byId.set((part as unknown as TranscriptToolCallPart).toolCallId, part);
  }
  return byId;
}

/**
 * Swap each tool-call part of `message` for the previous projection's native
 * part when the part's SOURCE object is unchanged — normalization (the bridge)
 * spreads tool-call parts into new objects every time, which would otherwise
 * re-render every tool card of a streaming message on every chunk.
 */
function reuseToolCallParts(
  previous: Projected,
  like: TranscriptMessageLike,
  message: TranscriptMessage,
): TranscriptMessage {
  if (message.role !== 'assistant' || previous.message.role !== 'assistant') return message;
  const sourceBefore = toolCallsById(previous.like.content);
  const sourceNow = toolCallsById(like.content);
  const nativeBefore = toolCallsById(previous.message.content);
  let reused = false;
  const content = message.content.map((part) => {
    if (part.type !== 'tool-call') return part;
    const before = sourceBefore.get(part.toolCallId);
    const native = nativeBefore.get(part.toolCallId);
    if (before === undefined || native === undefined || before !== sourceNow.get(part.toolCallId)) return part;
    reused = true;
    return native;
  });
  return reused ? { ...message, content } : message;
}

export class TranscriptProjector {
  private readonly stamps = new StatusStampCache();
  private readonly native = new WeakMap<TranscriptMessageLike, TranscriptMessage>();
  private previous = new Map<string, Projected>();

  /** The normalized message list — what the transcript reads, and the `ExternalThread({ messages })` workspace tabs feed. */
  projectMessages(
    state: ChatThreadState,
    messages: readonly TranscriptMessageLike[] = state.messages,
    unsent = unsentNow(),
  ): TranscriptMessage[] {
    const likes = stampServerStatuses(messages, state, this.stamps);
    const next = new Map<string, Projected>();
    const server = likes.map((like) => {
      const message = this.normalize(like);
      next.set(message.id, { like, message });
      return message;
    });
    this.previous = next;
    const serverIds = new Set(server.map((message) => message.id));
    const trailing = projectTrailingMessages(state, serverIds, unsent).map((like) => normalizeMessage(like));
    return [...server, ...trailing];
  }

  /** The pre-built repository `useExternalStoreRuntime` imports — a linear parent chain in list order. */
  projectRepository(state: ChatThreadState, unsent = unsentNow()): ReturnType<typeof toAuiRepository> {
    // The main transcript shows the window around a jump target while there is one.
    return toAuiRepository(this.projectMessages(state, state.windowMessages ?? state.messages, unsent));
  }

  private normalize(like: TranscriptMessageLike): TranscriptMessage {
    const cached = this.native.get(like);
    if (cached) return cached;
    let message = normalizeMessage(like);
    const previous = this.previous.get(message.id);
    if (previous) message = reuseToolCallParts(previous, like, message);
    this.native.set(like, message);
    return message;
  }
}
