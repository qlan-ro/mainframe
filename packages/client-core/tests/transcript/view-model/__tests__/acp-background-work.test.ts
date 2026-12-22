/** A launching call that links the terminal or session it started, and the call standing for a background task. */
import { describe, expect, it } from 'vitest';
import { SessionUpdateSchema } from '@qlan-ro/mainframe-types';
import { AcpItemAccumulator } from '../../../../src/transcript/view-model/acp-item-accumulator';
import { toolCallResult } from '../../../../src/transcript/view-model/tool-call-result';

const wire = (update: object) => SessionUpdateSchema.parse(update);

function resultAfter(...updates: object[]): unknown {
  const acc = new AcpItemAccumulator();
  for (const update of updates) acc.apply(wire(update));
  const [call] = acc.itemsInOrder;
  if (call?.kind !== 'tool-call') throw new Error('no tool call');
  return toolCallResult(call);
}

describe('a launching call', () => {
  const launch = { sessionUpdate: 'tool_call_update', toolCallId: 'tool:a', name: 'Bash', status: 'in_progress' };
  const link = (content: object) => ({ sessionUpdate: 'tool_call_content_chunk', toolCallId: 'tool:a', content });

  it.each<[string, object]>([
    ['a terminal', { type: 'terminal', terminalId: 't1' }],
    ['a session', { type: 'session', sessionId: 'chat-1/agent/a' }],
  ])('has no result yet while it only links %s', (_name, reference) => {
    expect(resultAfter(launch, link(reference))).toBeUndefined();
  });

  it('keeps its output as its result beside the link', () => {
    const done = {
      ...launch,
      status: 'completed',
      content: [
        { type: 'content', content: { type: 'text', text: 'Started in the background' } },
        { type: 'terminal', terminalId: 't1' },
      ],
    };
    expect(resultAfter(launch, done)).toBe('Started in the background');
  });
});

describe('the call standing for a background task', () => {
  const marker = { taskId: 'w1', kind: 'workflow' };
  const created = {
    sessionUpdate: 'tool_call_update',
    toolCallId: 'task:w1',
    title: 'Nightly audit',
    kind: 'other',
    status: 'in_progress',
    _meta: { '_mainframe.dev': { created: true, backgroundTask: marker } },
  };

  it('is held through its end without being rendered', () => {
    const acc = new AcpItemAccumulator({ strictCreation: true });
    const outcomes = [
      created,
      { sessionUpdate: 'tool_call_update', toolCallId: 'task:w1', status: 'completed', capabilities: null },
      {
        sessionUpdate: 'tool_call_update',
        toolCallId: 'tool:b',
        name: 'Read',
        status: 'completed',
        _meta: { '_mainframe.dev': { created: true } },
      },
    ].map((update) => acc.apply(wire(update)).kind);
    expect(outcomes).toEqual(['applied', 'applied', 'applied']);
    expect(acc.entitiesInOrder.map((entity) => entity.id)).toEqual(['task:w1', 'tool:b']);
    expect(acc.itemsInOrder.map((item) => item.id)).toEqual(['tool:b']);
  });
});
