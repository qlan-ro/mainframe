import { describe, expect, it } from 'vitest';
import type { SessionUpdate } from '@qlan-ro/mainframe-types';
import { AcpItemAccumulator } from '../../../../src/transcript/view-model/acp-item-accumulator';

function textBlock(text: string) {
  return { type: 'text' as const, text };
}

function imageBlock(data: string) {
  return { type: 'image' as const, data, mimeType: 'image/png' };
}

describe('AcpItemAccumulator — message/thought chunk + upsert', () => {
  it('a chunk creates the item, then appends on each subsequent chunk', () => {
    const acc = new AcpItemAccumulator();
    acc.apply({ sessionUpdate: 'agent_message_chunk', messageId: 'm1', content: textBlock('Looking ') });
    acc.apply({ sessionUpdate: 'agent_message_chunk', messageId: 'm1', content: textBlock('into it') });

    expect(acc.itemsInOrder).toEqual([
      { kind: 'message', id: 'm1', role: 'agent', content: [textBlock('Looking into it')], meta: undefined },
    ]);
  });

  it('an image chunk appends a new block; later text starts a new block, then coalesces into it', () => {
    const acc = new AcpItemAccumulator();
    acc.apply({ sessionUpdate: 'agent_message_chunk', messageId: 'm1', content: textBlock('Here:') });
    acc.apply({ sessionUpdate: 'agent_message_chunk', messageId: 'm1', content: imageBlock('aGk=') });
    acc.apply({ sessionUpdate: 'agent_message_chunk', messageId: 'm1', content: textBlock('And ') });
    acc.apply({ sessionUpdate: 'agent_message_chunk', messageId: 'm1', content: textBlock('after.') });

    expect(acc.itemsInOrder).toEqual([
      {
        kind: 'message',
        id: 'm1',
        role: 'agent',
        content: [textBlock('Here:'), imageBlock('aGk='), textBlock('And after.')],
        meta: undefined,
      },
    ]);
  });

  it('a multi-block upsert (resume replay) equals the same content accumulated by chunks', () => {
    const chunked = new AcpItemAccumulator();
    chunked.apply({ sessionUpdate: 'user_message_chunk', messageId: 'm1', content: textBlock('Look: ') });
    chunked.apply({ sessionUpdate: 'user_message_chunk', messageId: 'm1', content: imageBlock('aGk=') });

    const replayed = new AcpItemAccumulator();
    replayed.apply({
      sessionUpdate: 'user_message',
      messageId: 'm1',
      content: [textBlock('Look: '), imageBlock('aGk=')],
    });

    expect(replayed.itemsInOrder).toEqual(chunked.itemsInOrder);
  });

  it('an upsert with content replaces the accumulated blocks wholesale (the retry case)', () => {
    const acc = new AcpItemAccumulator();
    acc.apply({ sessionUpdate: 'agent_message_chunk', messageId: 'm1', content: textBlock('stale draft') });
    acc.apply({ sessionUpdate: 'agent_message_chunk', messageId: 'm1', content: imageBlock('aGk=') });
    acc.apply({
      sessionUpdate: 'agent_message',
      messageId: 'm1',
      content: [textBlock('replacement text')],
      _meta: { '_mainframe.dev': { attempt: 2 } },
    });

    expect(acc.itemsInOrder).toEqual([
      {
        kind: 'message',
        id: 'm1',
        role: 'agent',
        content: [textBlock('replacement text')],
        meta: { '_mainframe.dev': { attempt: 2 } },
      },
    ]);
  });

  it('an upsert with content: null clears the accumulated blocks', () => {
    const acc = new AcpItemAccumulator();
    acc.apply({ sessionUpdate: 'user_message_chunk', messageId: 'm1', content: textBlock('hello') });
    acc.apply({ sessionUpdate: 'user_message', messageId: 'm1', content: null });

    expect(acc.itemsInOrder).toEqual([{ kind: 'message', id: 'm1', role: 'user', content: [], meta: undefined }]);
  });

  it('an upsert with content omitted leaves the accumulated blocks unchanged (only meta patched)', () => {
    const acc = new AcpItemAccumulator();
    acc.apply({ sessionUpdate: 'agent_message_chunk', messageId: 'm1', content: textBlock('unchanged') });
    acc.apply({ sessionUpdate: 'agent_message', messageId: 'm1', _meta: { flag: true } });

    expect(acc.itemsInOrder).toEqual([
      { kind: 'message', id: 'm1', role: 'agent', content: [textBlock('unchanged')], meta: { flag: true } },
    ]);
  });

  it('agent_thought(_chunk) accumulates as a distinct item from agent_message on the same container id', () => {
    const acc = new AcpItemAccumulator();
    acc.apply({ sessionUpdate: 'agent_message_chunk', messageId: 'm1', content: textBlock('answer') });
    acc.apply({ sessionUpdate: 'agent_thought_chunk', messageId: 'm1-thought', content: textBlock('reasoning') });

    expect(acc.itemsInOrder).toEqual([
      { kind: 'message', id: 'm1', role: 'agent', content: [textBlock('answer')], meta: undefined },
      { kind: 'thought', id: 'm1-thought', content: [textBlock('reasoning')], meta: undefined },
    ]);
  });
});

describe('AcpItemAccumulator — tool_call_update patch grammar', () => {
  it('the first update creates the tool call with every field it sends', () => {
    const acc = new AcpItemAccumulator();
    acc.apply({
      sessionUpdate: 'tool_call_update',
      toolCallId: 't1',
      title: 'Read package.json',
      kind: 'read',
      status: 'pending',
      content: [],
      locations: [{ path: '/repo/package.json' }],
      rawInput: { file_path: '/repo/package.json' },
    });

    expect(acc.itemsInOrder).toEqual([
      {
        kind: 'tool-call',
        id: 't1',
        title: 'Read package.json',
        toolKind: 'read',
        status: 'pending',
        content: [],
        locations: [{ path: '/repo/package.json' }],
        rawInput: { file_path: '/repo/package.json' },
        rawOutput: undefined,
        meta: undefined,
      },
    ]);
  });

  it('an omitted field on a later patch leaves the existing value unchanged', () => {
    const acc = new AcpItemAccumulator();
    acc.apply({ sessionUpdate: 'tool_call_update', toolCallId: 't1', title: 'Read package.json', status: 'pending' });
    acc.apply({ sessionUpdate: 'tool_call_update', toolCallId: 't1', status: 'in_progress' });

    const item = acc.itemsInOrder[0];
    expect(item).toMatchObject({ title: 'Read package.json', status: 'in_progress' });
  });

  it('an explicit null on a later patch clears the field', () => {
    const acc = new AcpItemAccumulator();
    acc.apply({ sessionUpdate: 'tool_call_update', toolCallId: 't1', title: 'Bash', rawInput: { command: 'ls' } });
    acc.apply({ sessionUpdate: 'tool_call_update', toolCallId: 't1', rawInput: null });

    expect(acc.itemsInOrder[0]).toMatchObject({ title: 'Bash', rawInput: undefined });
  });

  it('a value patch replaces the field', () => {
    const acc = new AcpItemAccumulator();
    acc.apply({ sessionUpdate: 'tool_call_update', toolCallId: 't1', status: 'pending' });
    acc.apply({ sessionUpdate: 'tool_call_update', toolCallId: 't1', status: 'completed' });

    expect(acc.itemsInOrder[0]).toMatchObject({ status: 'completed' });
  });
});

describe('AcpItemAccumulator — tool_call_content_chunk', () => {
  it('appends one content item to the tool call, creating it if absent', () => {
    const acc = new AcpItemAccumulator();
    acc.apply({
      sessionUpdate: 'tool_call_content_chunk',
      toolCallId: 't1',
      content: { type: 'content', content: textBlock('{\n  "name": ') },
    });
    acc.apply({
      sessionUpdate: 'tool_call_content_chunk',
      toolCallId: 't1',
      content: { type: 'content', content: textBlock('"mainframe"\n}') },
    });

    const item = acc.itemsInOrder[0]!;
    expect(item.kind).toBe('tool-call');
    expect(item.kind === 'tool-call' && item.content).toEqual([
      { type: 'content', content: textBlock('{\n  "name": ') },
      { type: 'content', content: textBlock('"mainframe"\n}') },
    ]);
  });
});

describe('AcpItemAccumulator — subagent attribution', () => {
  it('preserves the _mainframe.dev parentToolCallId meta on a flattened tool call', () => {
    const acc = new AcpItemAccumulator();
    acc.apply({
      sessionUpdate: 'tool_call_update',
      toolCallId: 'sub-1',
      title: 'Grep for TODO',
      _meta: { '_mainframe.dev': { parentToolCallId: 'agent-1' } },
    });

    expect(acc.itemsInOrder[0]!.meta).toEqual({ '_mainframe.dev': { parentToolCallId: 'agent-1' } });
  });
});

describe('AcpItemAccumulator — ordering and session-level state', () => {
  it('preserves first-seen order across item kinds', () => {
    const acc = new AcpItemAccumulator();
    acc.apply({ sessionUpdate: 'user_message', messageId: 'u1', content: [textBlock('hi')] });
    acc.apply({ sessionUpdate: 'tool_call_update', toolCallId: 't1', title: 'Bash' });
    acc.apply({ sessionUpdate: 'agent_message_chunk', messageId: 'a1', content: textBlock('ok') });

    expect(acc.itemsInOrder.map((i) => i.id)).toEqual(['u1', 't1', 'a1']);
  });

  it('tracks the latest state_update and usage_update without creating items', () => {
    const acc = new AcpItemAccumulator();
    const state: SessionUpdate = { sessionUpdate: 'state_update', state: 'idle', stopReason: 'end_turn' };
    acc.apply(state);
    acc.apply({ sessionUpdate: 'usage_update', used: 100, size: 200000 });

    expect(acc.latestTurnState).toEqual(state);
    expect(acc.latestUsage).toEqual({ sessionUpdate: 'usage_update', used: 100, size: 200000 });
    expect(acc.itemsInOrder).toEqual([]);
  });

  it('reset() clears items and session-level state', () => {
    const acc = new AcpItemAccumulator();
    acc.apply({ sessionUpdate: 'user_message', messageId: 'u1', content: [textBlock('hi')] });
    acc.apply({ sessionUpdate: 'usage_update', used: 1, size: 2 });

    acc.reset();

    expect(acc.itemsInOrder).toEqual([]);
    expect(acc.latestUsage).toBeNull();
  });
});

describe('AcpItemAccumulator — strict creation (U1, D3 client half)', () => {
  const created = { '_mainframe.dev': { created: true } };

  it('a chunk for an unknown id returns needs-replay and leaves itemsInOrder empty', () => {
    const acc = new AcpItemAccumulator({ strictCreation: true });
    const outcome = acc.apply({ sessionUpdate: 'agent_message_chunk', messageId: 'm1', content: textBlock('hi') });

    expect(outcome).toEqual({ kind: 'needs-replay', created: false });
    expect(acc.itemsInOrder).toEqual([]);
  });

  it('a meta-only upsert for an unknown id returns needs-replay and leaves itemsInOrder empty', () => {
    const acc = new AcpItemAccumulator({ strictCreation: true });
    const outcome = acc.apply({ sessionUpdate: 'agent_message', messageId: 'm1', _meta: { flag: true } });

    expect(outcome).toEqual({ kind: 'needs-replay', created: false });
    expect(acc.itemsInOrder).toEqual([]);
  });

  it('a full-revision upsert without the marker for an unknown id returns needs-replay', () => {
    const acc = new AcpItemAccumulator({ strictCreation: true });
    const outcome = acc.apply({ sessionUpdate: 'agent_message', messageId: 'm1', content: [textBlock('hi')] });

    expect(outcome).toEqual({ kind: 'needs-replay', created: false });
    expect(acc.itemsInOrder).toEqual([]);
  });

  it('a tool_call_update without the marker for an unknown id returns needs-replay', () => {
    const acc = new AcpItemAccumulator({ strictCreation: true });
    const outcome = acc.apply({ sessionUpdate: 'tool_call_update', toolCallId: 't1', title: 'Read' });

    expect(outcome).toEqual({ kind: 'needs-replay', created: false });
    expect(acc.itemsInOrder).toEqual([]);
  });

  it('a tool_call_content_chunk for an unknown id returns needs-replay', () => {
    const acc = new AcpItemAccumulator({ strictCreation: true });
    const outcome = acc.apply({
      sessionUpdate: 'tool_call_content_chunk',
      toolCallId: 't1',
      content: { type: 'content', content: textBlock('{}') },
    });

    expect(outcome).toEqual({ kind: 'needs-replay', created: false });
    expect(acc.itemsInOrder).toEqual([]);
  });

  it('a marked message create builds the item in order', () => {
    const acc = new AcpItemAccumulator({ strictCreation: true });
    const outcome = acc.apply({
      sessionUpdate: 'agent_message',
      messageId: 'm1',
      content: [textBlock('hi')],
      _meta: created,
    });

    expect(outcome).toEqual({ kind: 'applied', created: true });
    expect(acc.itemsInOrder).toEqual([
      { kind: 'message', id: 'm1', role: 'agent', content: [textBlock('hi')], meta: created, origin: 'live' },
    ]);
  });

  it('a marked tool create builds the item in order', () => {
    const acc = new AcpItemAccumulator({ strictCreation: true });
    const outcome = acc.apply({
      sessionUpdate: 'tool_call_update',
      toolCallId: 't1',
      title: 'Read',
      kind: 'read',
      status: 'pending',
      _meta: created,
    });

    expect(outcome).toEqual({ kind: 'applied', created: true });
    expect(acc.itemsInOrder).toEqual([
      {
        kind: 'tool-call',
        id: 't1',
        title: 'Read',
        toolKind: 'read',
        status: 'pending',
        content: [],
        locations: undefined,
        rawInput: undefined,
        rawOutput: undefined,
        meta: created,
        origin: 'live',
      },
    ]);
  });

  it('a marked create for a known id replaces it in place, at the same index', () => {
    const acc = new AcpItemAccumulator({ strictCreation: true });
    acc.apply({ sessionUpdate: 'user_message', messageId: 'u1', content: [textBlock('first')], _meta: created });
    acc.apply({ sessionUpdate: 'agent_message', messageId: 'm1', content: [textBlock('hi')], _meta: created });
    const outcome = acc.apply({
      sessionUpdate: 'agent_message',
      messageId: 'm1',
      content: [textBlock('replaced')],
      _meta: created,
    });

    expect(outcome).toEqual({ kind: 'applied', created: false });
    expect(acc.itemsInOrder.map((i) => i.id)).toEqual(['u1', 'm1']);
    expect(acc.itemsInOrder[1]).toEqual({
      kind: 'message',
      id: 'm1',
      role: 'agent',
      content: [textBlock('replaced')],
      meta: created,
      origin: 'live',
    });
  });

  it('a clear for a known id deletes it; a clear for an unknown id returns ignored', () => {
    const acc = new AcpItemAccumulator({ strictCreation: true });
    acc.apply({ sessionUpdate: 'agent_message', messageId: 'm1', content: [textBlock('hi')], _meta: created });

    const known = acc.apply({ sessionUpdate: 'agent_message', messageId: 'm1', content: [], _meta: null });
    expect(known).toEqual({ kind: 'applied', created: false });
    expect(acc.itemsInOrder).toEqual([]);

    const unknown = acc.apply({ sessionUpdate: 'agent_message', messageId: 'm2', content: [], _meta: null });
    expect(unknown).toEqual({ kind: 'ignored', created: false });
    expect(acc.itemsInOrder).toEqual([]);
  });

  it('an item created while replaying has origin: replay; one created live has origin: live', () => {
    const acc = new AcpItemAccumulator({ strictCreation: true });
    acc.setReplaying(true);
    acc.apply({ sessionUpdate: 'agent_message', messageId: 'm1', content: [textBlock('replayed')], _meta: created });
    acc.setReplaying(false);
    acc.apply({ sessionUpdate: 'agent_message', messageId: 'm2', content: [textBlock('live')], _meta: created });

    expect(acc.itemsInOrder[0]!.origin).toBe('replay');
    expect(acc.itemsInOrder[1]!.origin).toBe('live');
  });

  it('a later chunk keeps the origin set at creation, even after the replaying flag flips', () => {
    const acc = new AcpItemAccumulator({ strictCreation: true });
    acc.setReplaying(true);
    acc.apply({ sessionUpdate: 'agent_message', messageId: 'm1', content: [textBlock('replayed')], _meta: created });
    acc.setReplaying(false);
    acc.apply({ sessionUpdate: 'agent_message_chunk', messageId: 'm1', content: textBlock(' more') });

    expect(acc.itemsInOrder[0]!.origin).toBe('replay');
  });
});

describe('AcpItemAccumulator — legacy mode (no strictCreation option) behaves like today', () => {
  it('a chunk for an unknown id still creates the item, with no origin field', () => {
    const acc = new AcpItemAccumulator();
    const outcome = acc.apply({ sessionUpdate: 'agent_message_chunk', messageId: 'm1', content: textBlock('hi') });

    expect(outcome).toEqual({ kind: 'applied', created: true });
    expect(acc.itemsInOrder[0]!.origin).toBeUndefined();
  });
});

describe('AcpItemAccumulator — empty-content clear (R2.1)', () => {
  it('a clear frame — empty content with _meta null — removes the item, leaving no blank bubble', () => {
    const acc = new AcpItemAccumulator();
    acc.apply({ sessionUpdate: 'agent_message', messageId: 'm1', content: [textBlock('partial answer')] });

    // The daemon's `clear_update` is the only sender of this exact shape, and
    // T16 keeps the retry marker off it — nothing rides a frame the client
    // deletes on receipt.
    acc.apply({ sessionUpdate: 'agent_message', messageId: 'm1', content: [], _meta: null });

    expect(acc.itemsInOrder).toEqual([]);
  });

  it('an empty-content upsert carrying meta is a live item, not a clear (skill-loaded and compaction pills)', () => {
    const acc = new AcpItemAccumulator();

    acc.apply({
      sessionUpdate: 'agent_message',
      messageId: 'm1',
      content: [],
      _meta: { '_mainframe.dev': { skillLoaded: { skillName: 'brainstorming', path: '/skills/b.md' } } },
    });

    expect(acc.itemsInOrder).toEqual([
      {
        kind: 'message',
        id: 'm1',
        role: 'agent',
        content: [],
        meta: { '_mainframe.dev': { skillLoaded: { skillName: 'brainstorming', path: '/skills/b.md' } } },
      },
    ]);
  });

  it('an empty-content upsert with _meta omitted revises the item rather than clearing it', () => {
    const acc = new AcpItemAccumulator();
    acc.apply({
      sessionUpdate: 'agent_message',
      messageId: 'm1',
      content: [textBlock('draft')],
      _meta: { flag: true },
    });

    acc.apply({ sessionUpdate: 'agent_message', messageId: 'm1', content: [] });

    expect(acc.itemsInOrder).toEqual([{ kind: 'message', id: 'm1', role: 'agent', content: [], meta: { flag: true } }]);
  });

  it('an empty-content chunk does NOT clear — only upsert clears (chunks only ever append)', () => {
    const acc = new AcpItemAccumulator();
    acc.apply({ sessionUpdate: 'agent_message_chunk', messageId: 'm1', content: textBlock('still here') });

    expect(acc.itemsInOrder).toHaveLength(1);
  });
});

describe('AcpItemAccumulator — a window that pages both ways', () => {
  const page = (...ids: string[]): SessionUpdate[] =>
    ids.map((id) => ({ sessionUpdate: 'agent_message', messageId: id, content: [textBlock(id)] }) as SessionUpdate);
  const order = (acc: AcpItemAccumulator) => acc.itemsInOrder.map((item) => item.id);

  it('drops an item and everything after it, and takes the same items back from a later page', () => {
    const acc = new AcpItemAccumulator();
    acc.prepend(page('m3', 'm4'));
    acc.prepend(page('m1', 'm2'));
    expect(acc.trimFrom('m3')).toEqual(['m3', 'm4']);
    expect(order(acc)).toEqual(['m1', 'm2']);
    expect(acc.has('m4')).toBe(false);
    acc.append(page('m3', 'm4'));
    expect(order(acc)).toEqual(['m1', 'm2', 'm3', 'm4']);
    expect(acc.trimFrom('unknown')).toEqual([]);
  });
});
