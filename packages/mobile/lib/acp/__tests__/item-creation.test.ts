import { expect, it } from 'vitest';
import type { SessionUpdate } from '@qlan-ro/mainframe-types';
import { isItemCreation, isItemRemoval } from '../item-creation';

const marker = { '_mainframe.dev': { created: true } };
const tool = {
  sessionUpdate: 'tool_call_update',
  toolCallId: 'tool',
  title: 'Bash',
  kind: 'execute',
  status: 'pending',
  rawInput: {},
  _meta: marker,
};

it.each(['user_message', 'agent_message', 'agent_thought'])('requires complete marked %s content', (sessionUpdate) => {
  const base = { sessionUpdate, messageId: 'message', _meta: marker };
  expect(isItemCreation({ ...base, content: [] } as SessionUpdate)).toBe(true);
  expect(isItemCreation({ ...base, content: [{ type: 'text', text: 'hi' }] } as SessionUpdate)).toBe(true);
  for (const content of [undefined, null, [{ type: 'text' }], 'partial']) {
    expect(isItemCreation({ ...base, content } as SessionUpdate)).toBe(false);
  }
});

it('accepts the actual tool creation fields without requiring omitted optional fields', () => {
  expect(isItemCreation(tool as SessionUpdate)).toBe(true);
  expect(isItemCreation({ ...tool, rawInput: null } as SessionUpdate)).toBe(true);
  expect(isItemCreation({ ...tool, content: [] } as SessionUpdate)).toBe(true);
});

it.each(['title', 'kind', 'status', 'rawInput'])('rejects a marked tool missing %s', (field) => {
  const partial = { ...tool } as Record<string, unknown>;
  delete partial[field];
  expect(isItemCreation(partial as SessionUpdate)).toBe(false);
});

it.each([{ title: null }, { kind: 'bogus' }, { status: 'done' }, { content: [{ type: 'bogus' }] }])(
  'rejects malformed tool creation %j',
  (patch) => expect(isItemCreation({ ...tool, ...patch } as SessionUpdate)).toBe(false),
);

it.each([
  undefined,
  {},
  { created: true },
  { '_mainframe.dev': { created: 'true' } },
  { '_mainframe.dev': { created: false } },
])('requires the exact namespaced boolean marker %j', (_meta) => {
  expect(isItemCreation({ ...tool, _meta } as SessionUpdate)).toBe(false);
});

it('distinguishes exact message removal from empty content or metadata alone', () => {
  const base = { sessionUpdate: 'agent_message', messageId: 'm' } as const;
  expect(isItemRemoval({ ...base, content: [], _meta: null })).toBe(true);
  expect(isItemRemoval({ ...base, content: [] })).toBe(false);
  expect(isItemRemoval({ ...base, content: null, _meta: null })).toBe(false);
  expect(isItemRemoval({ ...tool, content: [], _meta: null } as SessionUpdate)).toBe(false);
});
