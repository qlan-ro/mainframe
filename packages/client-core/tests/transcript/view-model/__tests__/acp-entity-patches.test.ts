/** The v2 patch grammar on transcript entities: omitted keeps, `null` clears, a value replaces; `_meta` patches by key. */
import { describe, expect, it } from 'vitest';
import { SessionUpdateSchema, type SessionUpdate } from '@qlan-ro/mainframe-types';
import { AcpItemAccumulator } from '../../../../src/transcript/view-model/acp-item-accumulator';

const wire = (update: object): SessionUpdate => SessionUpdateSchema.parse(update);
const text = (value: string) => ({ type: 'text', text: value });
const CREATED = { '_mainframe.dev': { created: true } };

function run(...updates: object[]) {
  const acc = new AcpItemAccumulator();
  for (const update of updates) acc.apply(wire(update));
  return acc.entitiesInOrder;
}

describe('message metadata', () => {
  const message = (fields: object) => ({ sessionUpdate: 'agent_message', messageId: 'm', ...fields });

  it.each<[string, object[], object]>([
    [
      'patches by top-level key, removing a null key',
      [message({ content: [text('a')], _meta: { a: 1, b: 1 } }), message({ _meta: { b: null, c: 2 } })],
      { content: [text('a')], meta: { a: 1, c: 2 } },
    ],
    [
      'clears whole on `_meta: null` beside real content',
      [message({ content: [text('a')], _meta: { a: 1 } }), message({ content: [text('b')], _meta: null })],
      { content: [text('b')], meta: undefined },
    ],
    [
      'keeps stored metadata when a chunk carries its own',
      [
        message({ content: [text('a')], _meta: { a: 1 } }),
        { sessionUpdate: 'agent_message_chunk', messageId: 'm', content: text('b'), _meta: { c: 3 } },
      ],
      { content: [text('ab')], meta: { a: 1 } },
    ],
    [
      'clears content on `content: null` and keeps it when omitted',
      [message({ content: [text('a')], _meta: { a: 1 } }), message({ content: null }), message({ _meta: { a: 2 } })],
      { content: [], meta: { a: 2 } },
    ],
    [
      'ignores a chunk whose block type it does not know',
      [
        message({ content: [text('a')] }),
        { sessionUpdate: 'agent_message_chunk', messageId: 'm', content: { type: 'hologram' } },
      ],
      { content: [text('a')] },
    ],
  ])('%s', (_name, updates, expected) => {
    const [entity] = run(...updates);
    expect(entity).toMatchObject(expected);
    if ('meta' in expected && expected.meta === undefined) expect(entity?.meta).toBeUndefined();
  });
});

describe('tool calls', () => {
  const call = (fields: object) => ({ sessionUpdate: 'tool_call_update', toolCallId: 't', ...fields });

  it('keeps the programmatic name apart from the title, and patches each field on its own', () => {
    const [entity] = run(
      call({ name: 'Bash', title: 'Run tests', kind: 'execute', status: 'paused', capabilities: { cancel: {} } }),
      call({ title: null, status: 'awaiting_quorum', kind: 'teleport' }),
    );
    expect(entity).toMatchObject({
      kind: 'tool-call',
      name: 'Bash',
      title: undefined,
      toolKind: 'teleport',
      status: 'awaiting_quorum',
      capabilities: { cancel: {} },
    });
  });

  it('clears capabilities and content on null, and skips tool content of an unknown type', () => {
    const [entity] = run(
      call({ capabilities: { cancel: {} }, content: [{ type: 'terminal', terminalId: 'term' }] }),
      { sessionUpdate: 'tool_call_content_chunk', toolCallId: 't', content: { type: 'hologram' } },
      call({ capabilities: null }),
    );
    expect(entity).toMatchObject({ capabilities: undefined, content: [{ type: 'terminal', terminalId: 'term' }] });
    expect(
      run(call({ content: [{ type: 'terminal', terminalId: 'term' }] }), call({ content: null }))[0],
    ).toMatchObject({
      content: [],
    });
  });
});

describe('session messages and compactions', () => {
  it('builds a compaction from its upserts and summary chunks', () => {
    const [entity] = run(
      { sessionUpdate: 'compaction_update', compactionId: 'c' },
      { sessionUpdate: 'compaction_summary_chunk', compactionId: 'c', content: text('Kept ') },
      { sessionUpdate: 'compaction_summary_chunk', compactionId: 'c', content: text('the plan') },
      { sessionUpdate: 'compaction_update', compactionId: 'c', status: 'failed', error: 'too long' },
    );
    expect(entity).toEqual({
      kind: 'compaction',
      id: 'c',
      origin: undefined,
      status: 'failed',
      summary: [text('Kept the plan')],
      error: 'too long',
      meta: undefined,
    });
  });

  it('needs a creation marker before a strict accumulator accepts either', () => {
    const acc = new AcpItemAccumulator({ strictCreation: true });
    const compaction = { sessionUpdate: 'compaction_update', compactionId: 'c', status: 'in_progress' };
    const message = { sessionUpdate: 'session_message', messageId: 's', senderSessionId: 'child', content: [] };
    expect(acc.apply(wire(compaction)).kind).toBe('needs-replay');
    expect(acc.apply(wire(message)).kind).toBe('needs-replay');
    expect(acc.apply(wire({ ...compaction, _meta: CREATED }))).toEqual({ kind: 'applied', created: true });
    expect(acc.apply(wire({ ...message, _meta: CREATED }))).toEqual({ kind: 'applied', created: true });
    expect(acc.entitiesInOrder.map((entity) => entity.kind)).toEqual(['compaction', 'session-message']);
    expect(acc.itemsInOrder).toEqual([]);
  });
});
