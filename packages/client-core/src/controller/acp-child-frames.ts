/**
 * How a chat shows its child sessions (subagents): inside its own transcript. The daemon keeps item
 * IDs unique across a root and its children, and its extension payloads (turn rows, replay batches,
 * history pages) carry child items root-scoped, so a folded child frame lands on the same entity
 * those payloads create.
 */
import type { SessionUpdate } from '@qlan-ro/mainframe-types';
import { isTranscriptUpdate } from '../transcript/view-model/entity-key';
import type { AcpSessionClientPort } from './acp-session-attachment-types';

type ChildLookup = Pick<AcpSessionClientPort, 'rootSessionOf'>;

/** Whether a request on `sessionId` is the chat's to answer: its own, or one of its children's. */
export function chatOwns(client: ChildLookup, chatId: string, sessionId: string): boolean {
  return sessionId === chatId || client.rootSessionOf?.(sessionId) === chatId;
}

/** A frame as the chat shows it: its own as it is, a child's folded into its transcript, any other none. */
export function frameForChat(
  client: ChildLookup,
  chatId: string,
  sessionId: string,
  update: SessionUpdate,
): SessionUpdate | undefined {
  if (sessionId === chatId) return update;
  return chatOwns(client, chatId, sessionId) ? foldIntoRoot(update) : undefined;
}

/**
 * What stays the child's own folds to nothing: its state (mirrored on its parent's
 * `subagent_update`), history markers and settings. A message from a known sender already shows in
 * the sender's transcript as the call that sent it; one with no known sender shows as the
 * user-role item the root-scoped payloads carry for it.
 */
function foldIntoRoot(update: SessionUpdate): SessionUpdate | undefined {
  switch (update.sessionUpdate) {
    case 'subagent_update':
      return update;
    case 'session_message':
      if (update.senderSessionId != null) return undefined;
      return {
        sessionUpdate: 'user_message',
        messageId: update.messageId,
        content: update.content,
        _meta: update._meta,
      };
    case 'session_message_chunk':
      return { ...update, sessionUpdate: 'user_message_chunk' };
    default:
      return isTranscriptUpdate(update) ? update : undefined;
  }
}
