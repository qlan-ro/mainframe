/** The next entity after one frame, by the v2 patch grammar. Pure: the accumulator owns storage and order. */
import type { ContentBlock, SessionUpdate, SessionUpdateOf, ToolCallContent } from '@qlan-ro/mainframe-types';
import {
  appendBlock,
  type AccumulatedCompactionItem,
  type AccumulatedEntity,
  type AccumulatedMessageItem,
  type AccumulatedSessionMessageItem,
  type AccumulatedThoughtItem,
  type AccumulatedToolCallItem,
  type AccumulatorItemOrigin,
} from './accumulated-item';
import type { EntityType } from './entity-key';
import { patchField, patchMeta } from './patch';

export interface EntityRef {
  type: EntityType;
  id: string;
  sessionId?: string;
  origin?: AccumulatorItemOrigin;
}

/** A first-seen entity, with every field at its protocol default. */
export function freshEntity({ type, id, sessionId, origin }: EntityRef): AccumulatedEntity {
  const base = { id, origin, ...(sessionId ? { sessionId } : {}) };
  switch (type) {
    case 'user_message':
      return { kind: 'message', role: 'user', content: [], ...base };
    case 'agent_message':
      return { kind: 'message', role: 'agent', content: [], ...base };
    case 'agent_thought':
      return { kind: 'thought', content: [], ...base };
    case 'tool_call':
      return { kind: 'tool-call', content: [], ...base };
    case 'session_message':
      return { kind: 'session-message', content: [], ...base };
    case 'compaction':
      return { kind: 'compaction', status: 'in_progress', summary: [], ...base };
  }
}

/** A streamed block appended; `null` is an unrecognised block, so nothing changes. */
export function withChunk(entity: AccumulatedEntity, block: ContentBlock | null): AccumulatedEntity {
  if (block === null) return entity;
  switch (entity.kind) {
    case 'compaction':
      return { ...entity, summary: appendBlock(entity.summary, block) };
    case 'tool-call':
      return entity;
    default:
      return { ...entity, content: appendBlock(entity.content, block) };
  }
}

export function withToolContent(
  entity: AccumulatedToolCallItem,
  content: ToolCallContent | null,
): AccumulatedToolCallItem {
  return content === null ? entity : { ...entity, content: [...entity.content, content] };
}

type MessageUpsert = { content?: ContentBlock[] | null; _meta?: Record<string, unknown> | null };

/** `content` replaces whole when present (chunks so far included); `_meta` patches by key. */
export function withMessageUpsert<E extends { content: ContentBlock[]; meta?: Record<string, unknown> }>(
  entity: E,
  update: MessageUpsert,
): E {
  return {
    ...entity,
    content: update.content === undefined ? entity.content : (update.content ?? []),
    meta: patchMeta(entity.meta, update._meta),
  };
}

export function withSessionMessage(
  entity: AccumulatedSessionMessageItem,
  update: SessionUpdateOf<'session_message'>,
): AccumulatedSessionMessageItem {
  return {
    ...withMessageUpsert(entity, update),
    senderSessionId: patchField(entity.senderSessionId, update.senderSessionId),
    recipientSessionId: patchField(entity.recipientSessionId, update.recipientSessionId),
    senderMessageId: patchField(entity.senderMessageId, update.senderMessageId),
    recipientMessageId: patchField(entity.recipientMessageId, update.recipientMessageId),
  };
}

/** `status: null` resets to `in_progress`; `summary: null` or `[]` clears it. */
export function withCompaction(
  entity: AccumulatedCompactionItem,
  update: SessionUpdateOf<'compaction_update'>,
): AccumulatedCompactionItem {
  return {
    ...entity,
    status: update.status === undefined ? entity.status : (update.status ?? 'in_progress'),
    summary: update.summary === undefined ? entity.summary : (update.summary ?? []),
    error: patchField(entity.error, update.error),
    meta: patchMeta(entity.meta, update._meta),
  };
}

/** Collections replace whole (`null` and `[]` both clear); `_meta` patches by key. */
export function withToolCallUpdate(
  entity: AccumulatedToolCallItem,
  update: SessionUpdateOf<'tool_call_update'>,
): AccumulatedToolCallItem {
  return {
    ...entity,
    name: patchField(entity.name, update.name),
    title: patchField(entity.title, update.title),
    toolKind: patchField(entity.toolKind, update.kind),
    status: patchField(entity.status, update.status),
    content: patchField(entity.content, update.content) ?? [],
    locations: patchField(entity.locations, update.locations),
    rawInput: patchField(entity.rawInput, update.rawInput),
    rawOutput: patchField(entity.rawOutput, update.rawOutput),
    capabilities: patchField(entity.capabilities, update.capabilities),
    meta: patchMeta(entity.meta, update._meta),
  };
}

/** The entity after `update`, which `updateEntity` already matched to this entity's type and ID. */
export function nextEntity(entity: AccumulatedEntity, update: SessionUpdate): AccumulatedEntity {
  switch (update.sessionUpdate) {
    case 'user_message_chunk':
    case 'agent_message_chunk':
    case 'agent_thought_chunk':
    case 'session_message_chunk':
    case 'compaction_summary_chunk':
      return withChunk(entity, update.content);
    case 'tool_call_content_chunk':
      return withToolContent(entity as AccumulatedToolCallItem, update.content);
    case 'user_message':
    case 'agent_message':
    case 'agent_thought':
      return withMessageUpsert(entity as AccumulatedMessageItem | AccumulatedThoughtItem, update);
    case 'session_message':
      return withSessionMessage(entity as AccumulatedSessionMessageItem, update);
    case 'compaction_update':
      return withCompaction(entity as AccumulatedCompactionItem, update);
    case 'tool_call_update':
      return withToolCallUpdate(entity as AccumulatedToolCallItem, update);
    default:
      return entity;
  }
}

/**
 * The daemon's `clear_update` (session_state.rs): empty content and an explicit `_meta: null` on a
 * message or thought removes it. Empty content alone does not: a pill's whole payload is its meta.
 */
export function isClearFrame(update: SessionUpdate): boolean {
  switch (update.sessionUpdate) {
    case 'user_message':
    case 'agent_message':
    case 'agent_thought':
      return Array.isArray(update.content) && update.content.length === 0 && update._meta === null;
    default:
      return false;
  }
}
