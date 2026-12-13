// Rebuilds message entities from received updates the way a client must:
// keyed by entity type and ID, upserts replace content, chunks append.

import { textOf } from '../expect.mjs';

const MESSAGE_TYPES = {
  user_message: 'user',
  user_message_chunk: 'user',
  agent_message: 'agent',
  agent_message_chunk: 'agent',
  agent_thought: 'thought',
  agent_thought_chunk: 'thought',
  session_message: 'session',
  session_message_chunk: 'session',
};

/** Map of `"<type>:<messageId>"` to `{ type, messageId, text, blocks, firstIndex }`. */
export function messages(updates) {
  const entities = new Map();
  for (const update of updates) {
    const type = MESSAGE_TYPES[update.sessionUpdate];
    if (!type) continue;
    const key = `${type}:${update.messageId}`;
    const entity = entities.get(key) ?? { type, messageId: update.messageId, blocks: [], firstIndex: update.index };
    if (update.sessionUpdate.endsWith('_chunk')) entity.blocks.push(update.content);
    else if (Array.isArray(update.content)) entity.blocks = [...update.content];
    else if (update.content === null) entity.blocks = [];
    entity.text = textOf(entity.blocks);
    entities.set(key, entity);
  }
  return entities;
}

export function ofType(entities, type) {
  return [...entities.values()].filter((entity) => entity.type === type);
}

/** The state updates for one session, in order. */
export function states(updates) {
  return updates.filter((update) => update.sessionUpdate === 'state_update');
}
