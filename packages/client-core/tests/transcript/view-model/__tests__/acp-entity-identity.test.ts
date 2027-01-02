/** ACP v2 gives each entity type its own ID space: one wire ID can name six unrelated entities. */
import { describe, expect, it } from 'vitest';
import { SessionUpdateSchema, type SessionUpdate } from '@qlan-ro/mainframe-types';
import { AcpItemAccumulator } from '../../../../src/transcript/view-model/acp-item-accumulator';
import { convertAcpItems } from '../../../../src/transcript/view-model/convert-acp-item';
import type { TranscriptMessage } from '../../../../src/transcript/view-model/transcript-message';

const wire = (update: object): SessionUpdate => SessionUpdateSchema.parse(update);
const text = (value: string) => [{ type: 'text', text: value }];

const SAME_ID = [
  { sessionUpdate: 'user_message', messageId: 'x', content: text('question') },
  { sessionUpdate: 'agent_message', messageId: 'x', content: text('answer') },
  { sessionUpdate: 'agent_thought', messageId: 'x', content: text('thinking') },
  { sessionUpdate: 'tool_call_update', toolCallId: 'x', name: 'Bash', status: 'in_progress' },
  { sessionUpdate: 'session_message', messageId: 'x', senderSessionId: 'child', content: text('hi') },
  { sessionUpdate: 'compaction_update', compactionId: 'x', status: 'completed' },
].map(wire);

const kinds = (acc: AcpItemAccumulator) => acc.entitiesInOrder.map((entity) => `${entity.kind}:${entity.id}`);

function filled(updates = SAME_ID): AcpItemAccumulator {
  const acc = new AcpItemAccumulator();
  for (const update of updates) acc.apply(update);
  return acc;
}

describe('one wire ID across entity types', () => {
  it('keeps one entity per type, and renders the transcript kinds and a completed compaction’s marker', () => {
    const acc = filled();
    expect(kinds(acc)).toEqual([
      'message:x',
      'message:x',
      'thought:x',
      'tool-call:x',
      'session-message:x',
      'compaction:x',
    ]);
    expect(acc.itemsInOrder.map((item) => item.kind)).toEqual([
      'message',
      'message',
      'thought',
      'tool-call',
      'message',
    ]);
    expect(acc.itemsInOrder[0]).toMatchObject({ role: 'user', content: text('question') });
    expect(acc.itemsInOrder[1]).toMatchObject({ role: 'agent', content: text('answer') });
    expect(acc.itemsInOrder[4]).toMatchObject({
      role: 'agent',
      content: [],
      meta: { '_mainframe.dev': { isCompacted: true } },
    });
  });

  it('streams a chunk and clears a message into its own type only', () => {
    const acc = filled();
    acc.apply(wire({ sessionUpdate: 'agent_message_chunk', messageId: 'x', content: text(' more')[0] }));
    acc.apply(wire({ sessionUpdate: 'user_message', messageId: 'x', content: [], _meta: null }));
    expect(kinds(acc)[0]).toBe('message:x');
    expect(acc.itemsInOrder[0]).toMatchObject({ role: 'agent', content: text('answer more') });
    expect(acc.entitiesInOrder).toHaveLength(5);
  });

  it('keeps the same wire ID apart when it belongs to another session', () => {
    const acc = new AcpItemAccumulator();
    acc.apply(SAME_ID[1]!, 'parent');
    acc.apply(SAME_ID[1]!, 'child');
    acc.apply(wire({ sessionUpdate: 'agent_message_chunk', messageId: 'x', content: text('!')[0] }), 'child');
    expect(acc.entitiesInOrder).toMatchObject([
      { sessionId: 'parent', content: text('answer') },
      { sessionId: 'child', content: text('answer!') },
    ]);
  });

  it('adopts a page entity whose wire ID the window already holds under another type', () => {
    const acc = filled([SAME_ID[3]!]);
    const items = acc.prepend([SAME_ID[1]!, SAME_ID[3]!]);
    expect(items.map((item) => item.kind)).toEqual(['message']);
    expect(kinds(acc)).toEqual(['message:x', 'tool-call:x']);
  });

  it.each<[string, (acc: AcpItemAccumulator, page: SessionUpdate[]) => void]>([
    ['below', (acc, page) => acc.append(page)],
    ['above', (acc, page) => acc.prepend(page)],
    ['before an item', (acc, page) => acc.insertBefore('held', page)],
  ])('adopts every entity type of a page that lands %s', (side, land) => {
    const acc = filled([wire({ sessionUpdate: 'user_message', messageId: 'held', content: text('held') })]);
    land(acc, SAME_ID);
    const page = kinds(filled());
    expect(kinds(acc)).toEqual(side === 'below' ? ['message:held', ...page] : [...page, 'message:held']);
    expect(acc.itemsInOrder).toHaveLength(6);
  });

  it('drops a trimmed entity without dropping a same-ID entity of another type', () => {
    const acc = filled([
      SAME_ID[1]!,
      wire({ sessionUpdate: 'user_message', messageId: 'y', content: [] }),
      SAME_ID[3]!,
    ]);
    acc.trimBefore('y');
    expect(
      acc.apply(wire({ sessionUpdate: 'agent_message_chunk', messageId: 'x', content: text('late')[0] })).kind,
    ).toBe('ignored');
    acc.apply(wire({ sessionUpdate: 'tool_call_update', toolCallId: 'x', status: 'completed' }));
    expect(kinds(acc)).toEqual(['message:y', 'tool-call:x']);
    expect(acc.itemsInOrder[1]).toMatchObject({ status: 'completed' });
  });

  it('anchors by wire ID at the earliest entity carrying it', () => {
    const acc = filled([
      wire({ sessionUpdate: 'user_message', messageId: 'a', content: [] }),
      SAME_ID[1]!,
      SAME_ID[3]!,
    ]);
    expect(acc.has('x')).toBe(true);
    acc.trimFrom('x');
    expect(kinds(acc)).toEqual(['message:a']);
    expect(acc.has('x')).toBe(false);
  });
});

it('converts same-ID items without a container into separate messages', () => {
  const messages = convertAcpItems(
    filled().itemsInOrder,
    () => new Date(0),
    (likes) => likes as TranscriptMessage[],
  );
  expect(messages.map((message) => [message.id, message.role])).toEqual([
    ['x', 'user'],
    ['x#agent_message', 'assistant'],
    ['x#agent_thought', 'assistant'],
    ['x#tool_call', 'assistant'],
  ]);
});
