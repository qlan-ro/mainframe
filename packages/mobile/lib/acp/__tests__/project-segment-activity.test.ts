import { afterEach, expect, it, vi } from 'vitest';
import { AcpItemAccumulator } from '../item-accumulator';
import { projectDisplayMessages } from '../project-display';

const ns = (fields: Record<string, unknown> = {}) => ({ '_mainframe.dev': { created: true, ...fields } });
function project(acc: AcpItemAccumulator) {
  return projectDisplayMessages({ chatId: 'chat', items: acc.itemsInOrder, queued: [], firstSeenAt: () => 'T' });
}
afterEach(() => vi.restoreAllMocks());

it('projects replay text and thought as settled unless each segment explicitly streams', () => {
  const acc = new AcpItemAccumulator({ strictCreation: true });
  acc.setReplaying(true);
  acc.apply({
    sessionUpdate: 'agent_message',
    messageId: 'history',
    content: [{ type: 'text', text: 'past' }],
    _meta: ns({ containerId: 'message' }),
  });
  acc.apply({
    sessionUpdate: 'agent_thought',
    messageId: 'thinking',
    content: [{ type: 'text', text: 'work' }],
    _meta: ns({ containerId: 'message', streaming: true }),
  });
  acc.apply({ sessionUpdate: 'state_update', state: 'running' });
  expect(project(acc)[0]?.content).toEqual([
    {
      type: 'text',
      text: 'past',
      segment: { itemId: 'history', key: '["history",0]', origin: 'replay', streaming: false },
    },
    {
      type: 'thinking',
      thinking: 'work',
      segment: { itemId: 'thinking', key: '["thinking",0]', origin: 'replay', streaming: true },
    },
  ]);
});

it('keeps stable block keys through patches and gives catch-up creation live origin', () => {
  const acc = new AcpItemAccumulator();
  acc.setReplaying(true);
  acc.apply({
    sessionUpdate: 'agent_message',
    messageId: 'm',
    content: [
      { type: 'text', text: 'a' },
      { type: 'image', data: 'image', mimeType: 'image/png' },
      { type: 'text', text: 'b' },
    ],
    _meta: ns({ streaming: true }),
  });
  acc.setReplaying(false);
  acc.apply({ sessionUpdate: 'agent_message_chunk', messageId: 'm', content: { type: 'text', text: 'c' } });
  acc.apply({
    sessionUpdate: 'agent_message',
    messageId: 'next',
    content: [{ type: 'text', text: 'live' }],
    _meta: ns(),
  });
  expect(project(acc).map((message) => message.content)).toEqual([
    [
      { type: 'text', text: 'a', segment: { itemId: 'm', key: '["m",0]', origin: 'replay', streaming: true } },
      { type: 'image', data: 'image', mediaType: 'image/png' },
      { type: 'text', text: 'bc', segment: { itemId: 'm', key: '["m",2]', origin: 'replay', streaming: true } },
    ],
    [{ type: 'text', text: 'live', segment: { itemId: 'next', key: '["next",0]', origin: 'live', streaming: false } }],
  ]);
});

it.each([false, undefined, 'invalid'])(
  'settles replaced streaming=%s without losing valid container metadata',
  (streaming) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const acc = new AcpItemAccumulator();
    acc.apply({
      sessionUpdate: 'agent_message',
      messageId: 'm',
      content: [{ type: 'text', text: 'kept' }],
      _meta: ns({ streaming: true, containerId: 'container' }),
    });
    acc.apply({ sessionUpdate: 'agent_message', messageId: 'm', _meta: ns({ streaming, containerId: 'container' }) });
    expect(project(acc)[0]).toMatchObject({
      id: 'container',
      content: [
        { type: 'text', text: 'kept', segment: { itemId: 'm', key: '["m",0]', origin: 'live', streaming: false } },
      ],
    });
  },
);

function addNestedTasks(acc: AcpItemAccumulator): void {
  for (const [id, parentToolCallId] of [
    ['outer', undefined],
    ['inner', 'outer'],
  ]) {
    acc.apply({
      sessionUpdate: 'tool_call_update',
      toolCallId: id!,
      title: 'Task',
      kind: 'think',
      status: 'in_progress',
      rawInput: {},
      _meta: ns({ subagent: true, parentToolCallId }),
    });
  }
}

it('preserves two independent nested streams despite malformed sibling metadata', () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const acc = new AcpItemAccumulator({ strictCreation: true });
  acc.setReplaying(true);
  addNestedTasks(acc);
  for (const [id, parent] of [
    ['first', 'outer'],
    ['second', 'inner'],
  ]) {
    acc.apply({
      sessionUpdate: 'agent_message',
      messageId: id!,
      content: [{ type: 'text', text: id! }],
      _meta: ns({ parentToolCallId: parent, streaming: true, isCompacted: 'invalid' }),
    });
  }
  expect(project(acc)[0]?.content).toMatchObject([
    {
      type: 'task_group',
      agentId: 'outer',
      calls: [
        {
          type: 'task_group',
          agentId: 'inner',
          calls: [
            {
              type: 'text',
              text: 'second',
              segment: { itemId: 'second', key: '["second",0]', origin: 'replay', streaming: true },
            },
          ],
        },
        {
          type: 'text',
          text: 'first',
          segment: { itemId: 'first', key: '["first",0]', origin: 'replay', streaming: true },
        },
      ],
    },
  ]);
});

it('exposes activity through the local renderer seam and removes it with the item', async () => {
  const { segmentActivityOf } = await import('../segment-activity');
  const acc = new AcpItemAccumulator({ strictCreation: true });
  acc.setReplaying(true);
  acc.apply({
    sessionUpdate: 'agent_message',
    messageId: 'm',
    content: [{ type: 'text', text: 'old' }],
    _meta: ns({ streaming: true }),
  });
  expect(segmentActivityOf(project(acc)[0]!.content[0]!)).toEqual({
    itemId: 'm',
    key: '["m",0]',
    origin: 'replay',
    streaming: true,
  });
  acc.apply({ sessionUpdate: 'agent_message', messageId: 'm', content: [], _meta: null });
  expect(project(acc)).toEqual([]);
  acc.setReplaying(false);
  acc.apply({ sessionUpdate: 'agent_message', messageId: 'm', content: [{ type: 'text', text: 'new' }], _meta: ns() });
  expect(segmentActivityOf(project(acc)[0]!.content[0]!)).toEqual({
    itemId: 'm',
    key: '["m",0]',
    origin: 'live',
    streaming: false,
  });
  expect(segmentActivityOf({ type: 'text', text: 'legacy gallery' })).toBeUndefined();
});
