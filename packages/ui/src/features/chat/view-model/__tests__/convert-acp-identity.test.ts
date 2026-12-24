/** What a conversion hands back unchanged, so the rows of untouched items do not render again. */
import { expect, it, onTestFinished, vi } from 'vitest';
import {
  AcpItemAccumulator,
  type AccumulatedItem,
} from '@qlan-ro/mainframe-client-core/transcript/view-model/acp-item-accumulator';
import type { TranscriptMessageLike } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import { TranscriptConverter } from '../convert-acp-item';
import { streamingTailChunk, streamingTailCreate, transcriptFrames } from '../../__tests__/transcript-fixture';
import { convert, createdAt, message, meta, text } from './acp-items';

it('converts again only the containers whose items changed, and in them only the parts of those items', () => {
  // assistant-ui stamps a sub-agent's nested transcript with the time of the conversion.
  vi.useFakeTimers({ now: createdAt });
  onTestFinished(() => void vi.useRealTimers());
  const accumulator = new AcpItemAccumulator({ strictCreation: true });
  const created = { created: true };
  for (const update of [
    ...transcriptFrames(1),
    {
      sessionUpdate: 'tool_call_update' as const,
      toolCallId: 'agent',
      _meta: meta({ ...created, subagent: true }),
    },
    {
      sessionUpdate: 'agent_message' as const,
      messageId: 'step',
      content: [text('exploring')],
      _meta: meta({ ...created, parentToolCallId: 'agent' }),
    },
    streamingTailCreate(1),
  ])
    accumulator.apply(update);
  const after = (update: Parameters<typeof accumulator.apply>[0]) => {
    accumulator.apply(update);
    return accumulator.itemsInOrder;
  };
  const more = { type: 'text' as const, text: ' more' };
  const steps: [string, () => readonly AccumulatedItem[], string[], string[]][] = [
    ['a chunk to the tail', () => after(streamingTailChunk(1, 0)), ['a2'], ['text']],
    [
      'a failed call',
      () => after({ sessionUpdate: 'tool_call_update', toolCallId: 'tc1-read', status: 'failed' }),
      ['a1'],
      ['tc1-read'],
    ],
    [
      'a chunk to a sub-agent’s step',
      () => after({ sessionUpdate: 'agent_message_chunk', messageId: 'step', content: more }),
      ['agent'],
      ['agent'],
    ],
    ['the tail gone', () => accumulator.itemsInOrder.slice(0, -1), [], []],
    [
      'the tail back as another item',
      () => [...accumulator.itemsInOrder.slice(0, -1), message('am2', 'again', { containerId: 'a2' })],
      ['a2'],
      ['text'],
    ],
  ];
  const partsOf = (messages: readonly TranscriptMessageLike[]) =>
    messages.flatMap(({ content }) => (typeof content === 'string' ? [] : content));
  const converter = new TranscriptConverter();
  let before = converter.convert(accumulator.itemsInOrder, () => createdAt);
  expect(before.map(({ id }) => id)).toEqual(['u1', 'a1', 'agent', 'a2']);
  for (const [change, next, touched, replaced] of steps) {
    const items = [...next()];
    const converted = converter.convert(items, () => createdAt);
    expect(
      converted.filter((one) => !before.includes(one)).map(({ id }) => id),
      change,
    ).toEqual(touched);
    const known = new Set<unknown>(partsOf(before));
    const fresh = partsOf(converted).filter((part) => !known.has(part));
    expect(
      fresh.map((part) => (part.type === 'tool-call' ? part.toolCallId : part.type)),
      change,
    ).toEqual(replaced);
    expect(converted, change).toEqual(convert(items));
    before = converted;
  }
});
