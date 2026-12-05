import { expect, it } from 'vitest';
import type { SessionUpdate } from '@qlan-ro/mainframe-types';
import { AcpItemAccumulator } from '../item-accumulator';

const marked = { '_mainframe.dev': { created: true } };
const creation = (messageId: string): SessionUpdate => ({
  sessionUpdate: 'agent_message',
  messageId,
  content: [{ type: 'text', text: messageId }],
  _meta: marked,
});

it.each([
  { sessionUpdate: 'user_message', messageId: 'unknown', content: [] },
  { sessionUpdate: 'agent_message', messageId: 'unknown', _meta: marked },
  { sessionUpdate: 'agent_thought', messageId: 'unknown', content: [] },
  ...['user_message_chunk', 'agent_message_chunk', 'agent_thought_chunk'].map((sessionUpdate) => ({
    sessionUpdate,
    messageId: 'unknown',
    content: { type: 'text', text: 'partial' },
    _meta: marked,
  })),
  { sessionUpdate: 'tool_call_update', toolCallId: 'unknown', status: 'completed' },
  {
    sessionUpdate: 'tool_call_content_chunk',
    toolCallId: 'unknown',
    content: {
      type: 'content',
      content: { type: 'text', text: 'partial' },
    },
  },
] as SessionUpdate[])('rejects unknown strict $sessionUpdate without changing transcript order', (update) => {
  const acc = new AcpItemAccumulator({ strictCreation: true });
  acc.apply(creation('accepted'));
  const before = acc.itemsInOrder;
  expect(acc.apply(update)).toEqual({ changed: false, created: false, needsReplay: true });
  expect(acc.itemsInOrder).toEqual(before);
  expect(acc.itemsInOrder.map((item) => item.id)).toEqual(['accepted']);
});

it('treats exact unknown removal as harmless and metadata-only empty creation as real', () => {
  const acc = new AcpItemAccumulator({ strictCreation: true });
  expect(acc.apply({ sessionUpdate: 'agent_thought', messageId: 'gone', content: [], _meta: null })).toEqual({
    changed: false,
    created: false,
    needsReplay: false,
  });
  expect(
    acc.apply({
      sessionUpdate: 'agent_message',
      messageId: 'pill',
      content: [],
      _meta: { '_mainframe.dev': { created: true, isCompacted: true } },
    }),
  ).toEqual({ changed: true, created: true, needsReplay: false });
  expect(acc.itemsInOrder[0]?.meta).toEqual({ '_mainframe.dev': { isCompacted: true } });
});

it('updates duplicate creation in place but appends a removed and recreated item', () => {
  const acc = new AcpItemAccumulator({ strictCreation: true });
  acc.apply(creation('one'));
  acc.apply(creation('two'));
  expect(acc.apply(creation('one'))).toEqual({ changed: true, created: false, needsReplay: false });
  expect(acc.itemsInOrder.map((item) => item.id)).toEqual(['one', 'two']);
  acc.apply({ sessionUpdate: 'agent_message', messageId: 'one', content: [], _meta: null });
  expect(acc.apply({ sessionUpdate: 'agent_message', messageId: 'one', content: [] }).needsReplay).toBe(true);
  acc.apply(creation('one'));
  expect(acc.itemsInOrder.map((item) => item.id)).toEqual(['two', 'one']);
});

it('preserves null, absent and replacement semantics on a known strict tool', () => {
  const acc = new AcpItemAccumulator({ strictCreation: true });
  acc.apply({
    sessionUpdate: 'tool_call_update',
    toolCallId: 'tool',
    title: 'Bash',
    kind: 'execute',
    status: 'in_progress',
    rawInput: { command: 'ls' },
    _meta: marked,
  });
  acc.apply({
    sessionUpdate: 'tool_call_content_chunk',
    toolCallId: 'tool',
    content: {
      type: 'content',
      content: { type: 'text', text: 'partial' },
    },
  });
  acc.apply({ sessionUpdate: 'tool_call_update', toolCallId: 'tool', title: null, rawInput: null, _meta: null });
  expect(acc.itemsInOrder[0]).toMatchObject({
    title: undefined,
    rawInput: undefined,
    meta: undefined,
    toolKind: 'execute',
    status: 'in_progress',
    content: [{ type: 'content', content: { type: 'text', text: 'partial' } }],
  });
  acc.apply({ sessionUpdate: 'tool_call_update', toolCallId: 'tool', content: [], status: 'completed' });
  expect(acc.itemsInOrder[0]).toMatchObject({ content: [], status: 'completed' });
  expect(acc.size).toBe(1);
});
