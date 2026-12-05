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

describe('AcpItemAccumulator tool calls', () => {
  const start: SessionUpdate = {
    sessionUpdate: 'tool_call_update',
    toolCallId: 'toolu_01',
    title: 'Bash',
    kind: 'execute',
    status: 'pending',
    locations: [{ path: '/repo' }],
    rawInput: { command: 'ls' },
  };

  it('creates the tool call from its first frame', () => {
    expect(apply(start).itemsInOrder).toEqual([
      {
        kind: 'tool-call',
        origin: 'live',
        id: 'toolu_01',
        title: 'Bash',
        toolKind: 'execute',
        status: 'pending',
        content: [],
        locations: [{ path: '/repo' }],
        rawInput: { command: 'ls' },
        rawOutput: undefined,
        meta: undefined,
      },
    ]);
  });

  it('leaves omitted fields unchanged and replaces the ones the patch names', () => {
    const accumulator = apply(start, {
      sessionUpdate: 'tool_call_update',
      toolCallId: 'toolu_01',
      status: 'completed',
    });

    expect(accumulator.itemsInOrder[0]).toMatchObject({
      title: 'Bash',
      toolKind: 'execute',
      status: 'completed',
      rawInput: { command: 'ls' },
      locations: [{ path: '/repo' }],
    });
  });

  it('clears a field the patch sets to null', () => {
    const accumulator = apply(start, {
      sessionUpdate: 'tool_call_update',
      toolCallId: 'toolu_01',
      locations: null,
      rawInput: null,
    });

    expect(accumulator.itemsInOrder[0]).toMatchObject({ locations: undefined, rawInput: undefined, title: 'Bash' });
  });

  it('replaces the whole content list on a tool_call_update', () => {
    const accumulator = apply(
      start,
      {
        sessionUpdate: 'tool_call_content_chunk',
        toolCallId: 'toolu_01',
        content: { type: 'content', content: { type: 'text', text: 'partial' } },
      },
      {
        sessionUpdate: 'tool_call_update',
        toolCallId: 'toolu_01',
        content: [{ type: 'content', content: { type: 'text', text: 'final' } }],
      },
    );

    expect((accumulator.itemsInOrder[0] as { content: unknown[] }).content).toEqual([
      { type: 'content', content: { type: 'text', text: 'final' } },
    ]);
  });

  it('appends one entry per tool_call_content_chunk without touching the other fields', () => {
    const accumulator = apply(
      start,
      {
        sessionUpdate: 'tool_call_content_chunk',
        toolCallId: 'toolu_01',
        content: { type: 'content', content: { type: 'text', text: 'one' } },
      },
      {
        sessionUpdate: 'tool_call_content_chunk',
        toolCallId: 'toolu_01',
        content: { type: 'content', content: { type: 'text', text: 'two' } },
      },
    );

    expect(accumulator.itemsInOrder[0]).toMatchObject({
      title: 'Bash',
      status: 'pending',
      content: [
        { type: 'content', content: { type: 'text', text: 'one' } },
        { type: 'content', content: { type: 'text', text: 'two' } },
      ],
    });
  });

  it('creates a bare tool call when a content chunk arrives before any update', () => {
    const accumulator = apply({
      sessionUpdate: 'tool_call_content_chunk',
      toolCallId: 'toolu_09',
      content: { type: 'content', content: { type: 'text', text: 'orphan' } },
    });

    expect(accumulator.itemsInOrder).toEqual([
      {
        kind: 'tool-call',
        origin: 'live',
        id: 'toolu_09',
        content: [{ type: 'content', content: { type: 'text', text: 'orphan' } }],
      },
    ]);
  });
});

describe('AcpItemAccumulator turn state and usage', () => {
  it('records the latest turn state without adding an item', () => {
    const accumulator = apply(
      textChunk('msg_1', 'hi'),
      { sessionUpdate: 'state_update', state: 'running' },
      {
        sessionUpdate: 'state_update',
        state: 'idle',
        stopReason: 'end_turn',
      },
    );

    expect(accumulator.latestTurnState).toEqual({
      sessionUpdate: 'state_update',
      state: 'idle',
      stopReason: 'end_turn',
    });
    expect(accumulator.size).toBe(1);
  });

  it('records the latest usage without adding an item', () => {
    const accumulator = apply({
      sessionUpdate: 'usage_update',
      used: 1_000,
      size: 200_000,
      _meta: { '_mainframe.dev': { percentage: 12 } },
    });

    expect(accumulator.latestUsage).toMatchObject({ used: 1_000, size: 200_000 });
    expect(accumulator.size).toBe(0);
  });

  it('reset() empties the items, the turn state, and the usage', () => {
    const accumulator = apply(
      textChunk('msg_1', 'hi'),
      { sessionUpdate: 'state_update', state: 'running' },
      { sessionUpdate: 'usage_update', used: 1, size: 2 },
    );

    accumulator.reset();

    expect(accumulator.itemsInOrder).toEqual([]);
    expect(accumulator.size).toBe(0);
    expect(accumulator.latestTurnState).toBeNull();
    expect(accumulator.latestUsage).toBeNull();
  });
});
