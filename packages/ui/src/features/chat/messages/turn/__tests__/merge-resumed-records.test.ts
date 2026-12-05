import { describe, expect, it } from 'vitest';
import type { TranscriptMessage } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import { mergeLivePreview, mergeResumedRecords } from '../merge-resumed-records';

it.each([
  [
    ['a', 'c'],
    ['a', 'b', 'c'],
    ['a', 'b', 'c'],
  ],
  [['a'], ['b'], ['a', 'b']],
  [
    ['a', 'b'],
    ['a', 'b'],
    ['a', 'b'],
  ],
])('merges saved %j and live %j in order', (saved, live, expected) => {
  const records = (ids: string[]) =>
    ids.map((id) => ({
      id,
      role: 'assistant' as const,
      createdAt: new Date(0),
      metadata: { custom: {} },
      content: [],
      status: { type: 'complete' as const, reason: 'stop' as const },
    }));
  expect(mergeResumedRecords(records(saved), records(live)).map(({ id }) => id)).toEqual(expected);
});

describe('mergeLivePreview — part by part (todo #467)', () => {
  const text = (itemId: string, value: string) => ({
    type: 'text' as const,
    text: value,
    providerMetadata: { mainframe: { itemId } },
  });
  const call = (id: string, result?: string) => ({
    type: 'tool-call' as const,
    toolCallId: id,
    toolName: 'Read',
    args: {},
    argsText: '{}',
    ...(result !== undefined && { result }),
  });
  const step = (id: string, content: readonly unknown[]) =>
    ({
      id,
      role: 'assistant',
      createdAt: new Date(0),
      metadata: { custom: {} },
      content,
      status: { type: 'complete', reason: 'stop' },
    }) as unknown as TranscriptMessage;
  const shown = (messages: readonly TranscriptMessage[]) =>
    messages.map((message) =>
      message.content.map((part) =>
        part.type === 'tool-call'
          ? `${part.toolCallId}:${String(part.result ?? 'pending')}`
          : `text:${part.type === 'text' ? part.text : ''}`,
      ),
    );

  it('takes settled history over a live copy with the same part count', () => {
    const saved = [step('s1', [text('s1', 'Reading the file.'), call('c1', 'done')])];
    const live = [step('s1', [text('s1', 'Reading the'), call('c1')])];
    expect(shown(mergeLivePreview(saved, live, true))).toEqual([['text:Reading the file.', 'c1:done']]);
  });

  it('while the card runs, keeps the live copy of a shared part and history for the parts the row cut', () => {
    const saved = [step('s1', [call('c0', 'ok'), text('s1', 'Read')])];
    const live = [step('s1', [text('s1', 'Read it all'), call('c2')])];
    expect(shown(mergeLivePreview(saved, live))).toEqual([['c0:ok', 'text:Read it all', 'c2:pending']]);
  });

  it('moves each part’s turn stamp with it', () => {
    const stamped = (message: TranscriptMessage, roles: string[]) =>
      ({
        ...message,
        metadata: { custom: { mainframe: { partTurns: roles.map((role) => ({ id: 'turn:t', part: 0, role })) } } },
      }) as unknown as TranscriptMessage;
    const saved = [stamped(step('s1', [call('c1', 'done')]), ['work'])];
    const live = [
      stamped(step('s1', [text('s0', 'First'), call('c1'), text('s2', 'Done')]), ['work', 'work', 'answer']),
    ];
    const [merged] = mergeLivePreview(saved, live, true);
    const roles = (merged!.metadata.custom.mainframe as { partTurns: { role: string }[] }).partTurns;
    expect(roles.map(({ role }) => role)).toEqual(['work', 'work', 'answer']);
  });

  it('fills in a part only the live copy has after settling, in the live order', () => {
    const saved = [step('s1', [call('c1', 'done')])];
    const live = [step('s1', [text('s0', 'First'), call('c1'), call('c2')])];
    expect(shown(mergeLivePreview(saved, live, true))).toEqual([['text:First', 'c1:done', 'c2:pending']]);
  });
});
