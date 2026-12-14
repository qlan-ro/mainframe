/**
 * A live-preview card's steps (todo #467): the copies its row drew live, merged part by part with the saved pages,
 * and held only until a loaded page holds them as drawn; then the history store owns them.
 */
import { renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';
import type { TranscriptMessage } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import { isTextUnit, messageUnits } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/turn-units';
import { scope } from '@qlan-ro/mainframe-client-core/test/turn-fixtures';
import { call as callItem, convert, message as messageItem } from '../../../view-model/__tests__/acp-items';
import { mergeLivePreview } from '../merge-resumed-records';
import { useStreamedSteps } from '../use-streamed-steps';

const text = (itemId: string, value = itemId) => ({
  type: 'text',
  text: value,
  providerMetadata: { mainframe: { itemId } },
});
const call = (toolCallId: string, result?: string) => ({
  type: 'tool-call',
  toolCallId,
  toolName: 'Read',
  args: {},
  argsText: '{}',
  ...(result !== undefined && { result }),
});
const step = (id: string, content: readonly object[] = [text(id)], roles?: readonly string[]) =>
  ({
    id,
    role: 'assistant',
    createdAt: new Date(0),
    metadata: {
      custom: roles && { mainframe: { partTurns: roles.map((role) => ({ id: 'turn:t', part: 0, role })) } },
    },
    content,
    status: { type: 'complete', reason: 'stop' },
  }) as unknown as TranscriptMessage;
const shown = (messages: readonly TranscriptMessage[]) =>
  messages.map(({ id, content }) => [
    id,
    ...content.map((part) =>
      part.type === 'tool-call'
        ? `${part.toolCallId}:${String(part.result ?? 'pending')}`
        : 'text' in part && part.text,
    ),
  ]);

const steps = (...ids: string[]) => ids.map((id) => step(id));
/** Steps as `shown` lists them, each with its one text. */
const drawn = (...ids: string[]) => ids.map((id) => [id, id]);

it.each<[string, TranscriptMessage[], TranscriptMessage[], boolean, (string | false)[][]]>([
  [
    'puts a step only the live copy has in its place',
    steps('a', 'c'),
    steps('a', 'b', 'c'),
    false,
    drawn('a', 'b', 'c'),
  ],
  ['puts later live steps after the saved ones', steps('a'), steps('b'), false, drawn('a', 'b')],
  ['shows a step both copies have once', steps('a', 'b'), steps('a', 'b'), false, drawn('a', 'b')],
  [
    'takes settled history over a live copy with the same part count',
    [step('s', [text('s', 'Reading the file.'), call('c1', 'done')])],
    [step('s', [text('s', 'Reading the'), call('c1')])],
    true,
    [['s', 'Reading the file.', 'c1:done']],
  ],
  [
    'while the card runs, keeps the live copy of a shared part and history for the parts the row cut',
    [step('s', [call('c0', 'ok'), text('s', 'Read')])],
    [step('s', [text('s', 'Read it all'), call('c2')])],
    false,
    [['s', 'c0:ok', 'Read it all', 'c2:pending']],
  ],
  [
    'fills in a part only the live copy has after settling, in the live order',
    [step('s', [call('c1', 'done')])],
    [step('s', [text('s0', 'First'), call('c1'), call('c2')])],
    true,
    [['s', 'First', 'c1:done', 'c2:pending']],
  ],
])('%s', (_what, saved, live, settled, expected) =>
  expect(shown(mergeLivePreview(saved, live, settled))).toEqual(expected),
);

it('moves each part’s turn stamp with it', () => {
  const saved = [step('s', [call('c1', 'done')], ['work'])];
  const live = [step('s', [text('s0'), call('c1'), text('s2')], ['work', 'work', 'answer'])];
  const [merged] = mergeLivePreview(saved, live, true);
  const { partTurns } = merged!.metadata.custom.mainframe as { partTurns: { role: string }[] };
  expect(partTurns.map(({ role }) => role)).toEqual(['work', 'work', 'answer']);
});

/** A Codex sub-agent's steps as the converter builds them: one `task:transcript` message, a part per item. */
function transcript(...ids: string[]): TranscriptMessage[] {
  const inTask = { parentToolCallId: 'task' };
  const items = ids.map((id) => (id.startsWith('m') ? messageItem(id, id, inTask) : callItem(id, inTask)));
  const [parent] = convert([callItem('task', { containerId: 'parent', subagent: true }), ...items]);
  const card = parent!.content[0] as { messages: readonly TranscriptMessage[] };
  return card.messages.filter(({ role }) => role === 'assistant');
}

it('keeps each text step’s key while the preview window slides', () => {
  const saved = transcript('m1', 's1', 'm2');
  const merged = [
    ['s1', 'm2', 's2'],
    ['m2', 's2', 'm3'],
    ['s2', 'm3', 's3'],
  ].map((ids) => mergeLivePreview(saved, transcript(...ids))[0]!);
  const { partKeys } = merged[0]!.metadata.custom.mainframe as { partKeys: string[] };
  expect(partKeys).toEqual(['m1#0', 's1#call', 'm2#0', 's2#call']);
  const keyOf = new Map<string, string>();
  for (const message of merged)
    for (const unit of messageUnits(message, scope()).filter(isTextUnit)) {
      keyOf.set(unit.itemId!, keyOf.get(unit.itemId!) ?? unit.key);
      expect([unit.itemId, unit.key]).toEqual([unit.itemId, keyOf.get(unit.itemId!)]);
    }
  expect([...keyOf.keys()]).toEqual(['m1', 'm2', 'm3']);
});

interface Props {
  live: readonly TranscriptMessage[];
  saved?: readonly TranscriptMessage[];
}
const row = (live: readonly TranscriptMessage[], saved?: readonly TranscriptMessage[]): Props => ({ live, saved });
const full = steps('s1', 's2');
const halfway = [step('s1', [text('s1', 's1 half')]), step('s2')];

it.each<[string, Props[], string[]]>([
  ['keeps a step that left the row while no page holds it', [row(steps('s2', 's3'))], ['s1', 's2', 's3']],
  [
    'lets it go once a page holds it as drawn',
    [row(steps('s2', 's3')), row(steps('s2', 's3'), full), row(steps('s3', 's4'), full)],
    ['s3', 's4'],
  ],
  [
    'keeps it while the page’s copy is older than the one the row drew',
    [row(steps('s2', 's3')), row(steps('s2', 's3'), halfway), row(steps('s3', 's4'), halfway)],
    ['s1', 's3', 's4'],
  ],
  [
    'places a step the page dropped back in the order the row drew it',
    [row(steps('s2', 's3'), steps('s2')), row(steps('s2', 's3', 's4'), steps('s2'))],
    ['s1', 's2', 's3', 's4'],
  ],
])('%s', (_what, updates, expected) => {
  const view = renderHook(({ live, saved }: Props) => useStreamedSteps(true, live, 'agent:prompt', saved), {
    initialProps: row(steps('s1', 's2')),
  });
  updates.forEach((props) => view.rerender(props));
  expect(view.result.current?.map(({ id }) => id)).toEqual(expected);
});
