/**
 * ACP gives each entity type its own ID space: a user message, an agent message, a thought and a
 * tool call may all be called `x` within one session. The accumulator keys entities by
 * (session, entity type, wire ID); the wire ID itself stays what correlates with the daemon.
 */
import type { SessionUpdate } from '@qlan-ro/mainframe-types';
import type { AccumulatedEntity } from './accumulated-item';

export type EntityType =
  'user_message' | 'agent_message' | 'agent_thought' | 'tool_call' | 'session_message' | 'compaction';

export type EntityKey = string & { readonly __entityKey: true };

export function entityKey(type: EntityType, id: string, sessionId = ''): EntityKey {
  return JSON.stringify([sessionId, type, id]) as EntityKey;
}

/** The wire ID of the user message shown under `containerId`: `user_message_id` in mainframe-acp. */
export function userMessageWireId(containerId: string): string {
  return `message:0:top:${containerId}`;
}

export function entityTypeOf(entity: AccumulatedEntity): EntityType {
  switch (entity.kind) {
    case 'message':
      return entity.role === 'user' ? 'user_message' : 'agent_message';
    case 'thought':
      return 'agent_thought';
    case 'tool-call':
      return 'tool_call';
    case 'session-message':
      return 'session_message';
    case 'compaction':
      return 'compaction';
  }
}

export function keyOf(entity: AccumulatedEntity): EntityKey {
  return entityKey(entityTypeOf(entity), entity.id, entity.sessionId);
}

export function isTranscriptUpdate(update: SessionUpdate): boolean {
  return updateEntity(update) !== undefined;
}

/** The entity a transcript update addresses, or none for session-scoped and transient updates. */
export function updateEntity(update: SessionUpdate): { type: EntityType; id: string } | undefined {
  switch (update.sessionUpdate) {
    case 'user_message':
    case 'user_message_chunk':
      return { type: 'user_message', id: update.messageId };
    case 'agent_message':
    case 'agent_message_chunk':
      return { type: 'agent_message', id: update.messageId };
    case 'agent_thought':
    case 'agent_thought_chunk':
      return { type: 'agent_thought', id: update.messageId };
    case 'tool_call_update':
    case 'tool_call_content_chunk':
      return { type: 'tool_call', id: update.toolCallId };
    case 'session_message':
    case 'session_message_chunk':
      return { type: 'session_message', id: update.messageId };
    case 'compaction_update':
    case 'compaction_summary_chunk':
      return { type: 'compaction', id: update.compactionId };
    default:
      return undefined;
  }
}
