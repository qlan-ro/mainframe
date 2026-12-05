import { expect, it } from 'vitest';
import { AcpItemAccumulator } from '../item-accumulator';

const meta = { '_mainframe.dev': { created: true, streaming: true } };

it.each([false, true])('tracks origin independently of strict creation=%s', (strictCreation) => {
  const acc = new AcpItemAccumulator({ strictCreation });
  acc.setReplaying(true);
  acc.apply({
    sessionUpdate: 'agent_message',
    messageId: 'history',
    content: [{ type: 'text', text: 'old' }],
    _meta: meta,
  });
  acc.apply({
    sessionUpdate: 'agent_thought',
    messageId: 'thought',
    content: [{ type: 'text', text: 'thought' }],
    _meta: meta,
  });
  acc.apply({
    sessionUpdate: 'tool_call_update',
    toolCallId: 'tool',
    title: 'Bash',
    kind: 'execute',
    status: 'in_progress',
    rawInput: {},
    _meta: meta,
  });
  acc.setReplaying(false);
  acc.apply({
    sessionUpdate: 'agent_message_chunk',
    messageId: 'history',
    content: { type: 'text', text: ' patched' },
  });
  acc.apply({ sessionUpdate: 'agent_message', messageId: 'live', content: [], _meta: meta });
  expect(acc.itemsInOrder.map(({ id, origin }) => [id, origin])).toEqual([
    ['history', 'replay'],
    ['thought', 'replay'],
    ['tool', 'replay'],
    ['live', 'live'],
  ]);
  expect(acc.itemsInOrder[0]?.content).toEqual([{ type: 'text', text: 'old patched' }]);
  expect(acc.itemsInOrder[2]).toMatchObject({ status: 'in_progress' });
});

it('does not retain replay origin or activity across removal and recreation', () => {
  const acc = new AcpItemAccumulator({ strictCreation: true });
  acc.setReplaying(true);
  acc.apply({ sessionUpdate: 'agent_message', messageId: 'm', content: [], _meta: meta });
  acc.setReplaying(false);
  acc.apply({ sessionUpdate: 'agent_message', messageId: 'm', content: [], _meta: null });
  acc.apply({
    sessionUpdate: 'agent_message',
    messageId: 'm',
    content: [],
    _meta: { '_mainframe.dev': { created: true } },
  });
  expect(acc.itemsInOrder).toEqual([
    { kind: 'message', id: 'm', role: 'agent', origin: 'live', content: [], meta: { '_mainframe.dev': {} } },
  ]);
});

it('preserves known patch semantics after switching creation policy', () => {
  const acc = new AcpItemAccumulator();
  acc.apply({
    sessionUpdate: 'agent_message_chunk',
    messageId: 'm',
    content: { type: 'text', text: 'old' },
    _meta: meta,
  });
  acc.setStrictCreation(true);
  acc.apply({ sessionUpdate: 'agent_message', messageId: 'm', _meta: { '_mainframe.dev': { containerId: 'c' } } });
  expect(acc.itemsInOrder[0]).toMatchObject({
    content: [{ type: 'text', text: 'old' }],
    meta: { '_mainframe.dev': { containerId: 'c' } },
  });
  acc.apply({ sessionUpdate: 'agent_message', messageId: 'm', content: null });
  expect(acc.itemsInOrder[0]?.content).toEqual([]);
  acc.apply({ sessionUpdate: 'agent_message', messageId: 'm', _meta: null });
  expect(acc.itemsInOrder[0]?.meta).toBeUndefined();
  expect(acc.size).toBe(1);
});
