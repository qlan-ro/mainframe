import { describe, it, expect } from 'vitest';
import type { SessionUpdate } from '@qlan-ro/mainframe-types';
import { AcpItemAccumulator } from '../item-accumulator';

function apply(...updates: SessionUpdate[]): AcpItemAccumulator {
  const accumulator = new AcpItemAccumulator();
  for (const update of updates) accumulator.apply(update);
  return accumulator;
}

const textChunk = (messageId: string, text: string): SessionUpdate => ({
  sessionUpdate: 'agent_message_chunk',
  messageId,
  content: { type: 'text', text },
});

describe('AcpItemAccumulator message chunks', () => {
  it('coalesces consecutive text chunks into one trailing text block', () => {
    const accumulator = apply(textChunk('msg_1', 'Looking '), textChunk('msg_1', 'into it'));

    expect(accumulator.itemsInOrder).toEqual([
      {
        kind: 'message',
        origin: 'live',
        id: 'msg_1',
        role: 'agent',
        content: [{ type: 'text', text: 'Looking into it' }],
        meta: undefined,
      },
    ]);
  });

  it('starts a new block when a non-text chunk follows text', () => {
    const accumulator = apply(textChunk('msg_1', 'here:'), {
      sessionUpdate: 'agent_message_chunk',
      messageId: 'msg_1',
      content: { type: 'image', data: 'AAA', mimeType: 'image/png' },
    });

    expect((accumulator.itemsInOrder[0] as { content: unknown[] }).content).toEqual([
      { type: 'text', text: 'here:' },
      { type: 'image', data: 'AAA', mimeType: 'image/png' },
    ]);
  });

  it('starts a new text block after an image', () => {
    const accumulator = apply(
      {
        sessionUpdate: 'agent_message_chunk',
        messageId: 'msg_1',
        content: { type: 'image', data: 'AAA', mimeType: 'image/png' },
      },
      textChunk('msg_1', 'done'),
    );

    expect((accumulator.itemsInOrder[0] as { content: unknown[] }).content).toEqual([
      { type: 'image', data: 'AAA', mimeType: 'image/png' },
      { type: 'text', text: 'done' },
    ]);
  });

  it('keeps a user chunk, an agent chunk, and a thought as three items in arrival order', () => {
    const accumulator = apply(
      { sessionUpdate: 'user_message_chunk', messageId: 'msg_u', content: { type: 'text', text: 'hi' } },
      { sessionUpdate: 'agent_thought_chunk', messageId: 'msg_t', content: { type: 'text', text: 'hmm' } },
      textChunk('msg_a', 'hello'),
    );

    expect(accumulator.itemsInOrder.map((i) => [i.id, i.kind])).toEqual([
      ['msg_u', 'message'],
      ['msg_t', 'thought'],
      ['msg_a', 'message'],
    ]);
    expect((accumulator.itemsInOrder[0] as { role: string }).role).toBe('user');
  });
});

describe('AcpItemAccumulator upserts', () => {
  it('replaces the accumulated content wholesale', () => {
    const accumulator = apply(textChunk('msg_1', 'first draft'), {
      sessionUpdate: 'agent_message',
      messageId: 'msg_1',
      content: [{ type: 'text', text: 'final answer' }],
      _meta: { '_mainframe.dev': { attempt: 2, reason: 'overloaded_error' } },
    });

    expect(accumulator.itemsInOrder).toEqual([
      {
        kind: 'message',
        origin: 'live',
        id: 'msg_1',
        role: 'agent',
        content: [{ type: 'text', text: 'final answer' }],
        meta: { '_mainframe.dev': { attempt: 2, reason: 'overloaded_error' } },
      },
    ]);
  });

  it('leaves content untouched when the frame has no content key (metadata-only patch)', () => {
    const accumulator = apply(textChunk('msg_1', 'kept'), {
      sessionUpdate: 'agent_message',
      messageId: 'msg_1',
      _meta: { '_mainframe.dev': { messageMeta: { cost_usd: 0.01 } } },
    });

    expect(accumulator.itemsInOrder).toEqual([
      {
        kind: 'message',
        origin: 'live',
        id: 'msg_1',
        role: 'agent',
        content: [{ type: 'text', text: 'kept' }],
        meta: { '_mainframe.dev': { messageMeta: { cost_usd: 0.01 } } },
      },
    ]);
  });

  it('clears the meta when the frame carries _meta: null alongside content', () => {
    const accumulator = apply(
      { sessionUpdate: 'agent_message', messageId: 'msg_1', content: [{ type: 'text', text: 'a' }], _meta: { x: 1 } },
      { sessionUpdate: 'agent_message', messageId: 'msg_1', content: [{ type: 'text', text: 'b' }], _meta: null },
    );

    expect(accumulator.itemsInOrder).toEqual([
      {
        kind: 'message',
        origin: 'live',
        id: 'msg_1',
        role: 'agent',
        content: [{ type: 'text', text: 'b' }],
        meta: undefined,
      },
    ]);
  });

  it('keeps an empty item when only its content is empty', () => {
    const accumulator = apply({
      sessionUpdate: 'agent_message',
      messageId: 'msg_1',
      content: [],
      _meta: { '_mainframe.dev': { isCompacted: true } },
    });

    expect(accumulator.size).toBe(1);
    expect(accumulator.itemsInOrder[0]).toEqual({
      kind: 'message',
      origin: 'live',
      id: 'msg_1',
      role: 'agent',
      content: [],
      meta: { '_mainframe.dev': { isCompacted: true } },
    });
  });

  it('keeps an item whose content is cleared with null but whose meta stays', () => {
    const accumulator = apply(textChunk('msg_1', 'partial'), {
      sessionUpdate: 'agent_message',
      messageId: 'msg_1',
      content: null,
      _meta: { '_mainframe.dev': { timestamp: 'T' } },
    });

    expect(accumulator.itemsInOrder).toEqual([
      {
        kind: 'message',
        origin: 'live',
        id: 'msg_1',
        role: 'agent',
        content: [],
        meta: { '_mainframe.dev': { timestamp: 'T' } },
      },
    ]);
  });

  it('deletes the item on the clear frame — empty content together with null meta', () => {
    const accumulator = apply(textChunk('msg_1', 'abandoned'), textChunk('msg_2', 'kept'), {
      sessionUpdate: 'agent_message',
      messageId: 'msg_1',
      content: [],
      _meta: null,
    });

    expect(accumulator.size).toBe(1);
    expect(accumulator.itemsInOrder.map((i) => i.id)).toEqual(['msg_2']);
  });

  it('does not resurrect the order slot of a cleared item that comes back', () => {
    const accumulator = apply(
      textChunk('msg_1', 'a'),
      textChunk('msg_2', 'b'),
      { sessionUpdate: 'agent_message', messageId: 'msg_1', content: [], _meta: null },
      textChunk('msg_1', 'again'),
    );

    expect(accumulator.itemsInOrder.map((i) => i.id)).toEqual(['msg_2', 'msg_1']);
  });
});
