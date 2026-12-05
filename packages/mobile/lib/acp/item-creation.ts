import type { SessionUpdate } from '@qlan-ro/mainframe-types';
import {
  ITEM_CREATED_META_KEY,
  MAINFRAME_META_NAMESPACE,
  MessageUpsertSchema,
  ToolCallUpdateSchema,
} from '@qlan-ro/mainframe-types';

type MessageUpsert = Extract<SessionUpdate, { sessionUpdate: 'user_message' | 'agent_message' | 'agent_thought' }>;

function isMessageUpsert(update: SessionUpdate): update is MessageUpsert {
  return (
    update.sessionUpdate === 'user_message' ||
    update.sessionUpdate === 'agent_message' ||
    update.sessionUpdate === 'agent_thought'
  );
}

export function itemIdOf(update: SessionUpdate): string | undefined {
  switch (update.sessionUpdate) {
    case 'user_message':
    case 'agent_message':
    case 'agent_thought':
    case 'user_message_chunk':
    case 'agent_message_chunk':
    case 'agent_thought_chunk':
      return update.messageId;
    case 'tool_call_update':
    case 'tool_call_content_chunk':
      return update.toolCallId;
    default:
      return undefined;
  }
}

export function isItemRemoval(update: SessionUpdate): boolean {
  return (
    isMessageUpsert(update) && Array.isArray(update.content) && update.content.length === 0 && update._meta === null
  );
}

export function isItemCreation(update: SessionUpdate): boolean {
  if (!isMessageUpsert(update) && update.sessionUpdate !== 'tool_call_update') return false;
  const ns = update._meta?.[MAINFRAME_META_NAMESPACE];
  if (!ns || typeof ns !== 'object' || Array.isArray(ns)) return false;
  if ((ns as Record<string, unknown>)[ITEM_CREATED_META_KEY] !== true) return false;
  if (isMessageUpsert(update)) return Array.isArray(update.content) && MessageUpsertSchema.safeParse(update).success;
  if (update.sessionUpdate !== 'tool_call_update') return false;
  return (
    typeof update.title === 'string' &&
    update.kind != null &&
    update.status != null &&
    update.rawInput !== undefined &&
    ToolCallUpdateSchema.safeParse(update).success
  );
}

export function withoutCreationMarker(meta: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  const ns = meta?.[MAINFRAME_META_NAMESPACE];
  if (!ns || typeof ns !== 'object' || Array.isArray(ns) || !(ITEM_CREATED_META_KEY in ns)) return meta;
  const remaining = { ...ns } as Record<string, unknown>;
  delete remaining[ITEM_CREATED_META_KEY];
  return { ...meta, [MAINFRAME_META_NAMESPACE]: remaining };
}
