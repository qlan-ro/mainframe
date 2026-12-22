/** Presentation sources (work, final answer) ride beside the parts they cover, and never change what is shown. */
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { SessionUpdateSchema, type PresentationSource, type TranscriptPresentation } from '@qlan-ro/mainframe-types';
import { AcpItemAccumulator } from '@qlan-ro/mainframe-client-core/transcript/view-model/acp-item-accumulator';
import type { MainframeMessageMeta } from '@qlan-ro/mainframe-client-core/transcript/view-model/message-meta';
import { call, convert, image, message, text, thought } from './acp-items';

const work: TranscriptPresentation = {
  version: 1,
  provider: 'codex',
  turnId: '["thread","turn"]',
  phase: 'work',
  state: 'completed',
  finalEligible: false,
};
const source = (
  sourceMessageId: string,
  sourceBlockIndex: number,
  target: PresentationSource['target'],
  presentation = work,
): PresentationSource => ({ sourceMessageId, sourceBlockIndex, streaming: false, presentation, target });
const range = (id: string, startUtf16: number, endUtf16: number, block = 0, presentation = work) =>
  source(id, block, { type: 'text', contentBlockIndex: block, startUtf16, endUtf16 }, presentation);
const whole = (id: string, block = 0) => source(id, block, { type: 'block', contentBlockIndex: block });
const sourced = (...sources: PresentationSource[]) => ({ presentationSources: { version: 1, sources } });

it('maps text ranges, joined thoughts, calls and images onto their parts, which stay as they were', () => {
  const prefix = 'Work 🛠️\n\n';
  const answer = prefix + 'Final 😀é';
  const final: TranscriptPresentation = { ...work, phase: 'final_answer', finalEligible: true };
  const items = (sources: object[]) => [
    thought('thought', [text('a😀'), text('b')], { containerId: 'c', ...sources[0] }),
    call('call', { containerId: 'c', ...sources[1] }),
    message('answer', [text(answer), image('aGVsbG8=')], { containerId: 'c', ...sources[2] }, { origin: 'replay' }),
  ];
  const [plain] = convert(items([]));
  const [mapped] = convert(
    items([
      sourced(range('a', 0, 3), range('b', 0, 1, 1)),
      sourced(whole('call')),
      {
        messageMeta: { hiddenPromptEvent: 'Checks finished' },
        ...sourced(
          range('work', 0, prefix.length),
          range('final', prefix.length, answer.length, 0, final),
          whole('image', 1),
        ),
      },
    ]),
  );
  expect({ ...mapped, metadata: undefined }).toEqual({ ...plain, metadata: undefined });
  expect(mapped).toMatchObject({
    content: [
      { type: 'reasoning', text: 'a😀b' },
      { type: 'tool-call' },
      { type: 'text', text: answer, status: { type: 'complete' } },
      { type: 'image', image: 'data:image/png;base64,aGVsbG8=' },
    ],
    metadata: {
      custom: {
        mainframe: {
          hiddenPromptEvent: 'Checks finished',
          partSources: {
            0: [
              { sourceMessageId: 'a', startUtf16: 0, endUtf16: 3 },
              { sourceMessageId: 'b', startUtf16: 3, endUtf16: 4 },
            ],
            1: [{ sourceMessageId: 'call' }],
            2: [
              { sourceMessageId: 'work', startUtf16: 0, endUtf16: prefix.length },
              {
                sourceMessageId: 'final',
                startUtf16: prefix.length,
                endUtf16: answer.length,
                presentation: { phase: 'final_answer' },
              },
            ],
            3: [{ sourceMessageId: 'image' }],
          },
        },
      },
    },
  });
});

const reply = (fields: object) => message('item', 'a😀b', fields);
/** A pair of surrogates split across two blocks: each range is whole in its own, and cuts 😀 once they join. */
const split = (fields: object) => thought('item', [text('\ud83d'), text('\ude00')], fields);

it.each([
  ['cut a surrogate pair', reply, [range('a', 0, 2), range('b', 2, 4)]],
  ['start before the text', reply, [range('a', -1, 4)]],
  ['end past the text', reply, [range('a', 0, 5)]],
  ['leave a gap', reply, [range('a', 0, 1), range('b', 3, 4)]],
  ['overlap', reply, [range('a', 0, 3), range('b', 1, 4)]],
  ['name a source twice', reply, [range('a', 0, 1), range('a', 1, 4)]],
  ['are empty', reply, [range('a', 0, 0), range('b', 0, 4)]],
  ['cut a surrogate pair only once joined', split, [range('a', 0, 1), range('b', 0, 1, 1)]],
] as const)('drops the sources of a part whose ranges %s, and still shows it', (_name, item, sources) => {
  expect(convert([item(sourced(...sources))])).toEqual(convert([item({})]));
});

it('renders the Rust replay of a compacted tool-first final with completed presentation', () => {
  const fixture = new URL(
    '../../../../../../core-rs/crates/mainframe-acp/fixtures/tool-first-replay.json',
    import.meta.url,
  );
  const accumulator = new AcpItemAccumulator({ strictCreation: true });
  accumulator.setReplaying(true);
  for (const update of SessionUpdateSchema.array().parse(JSON.parse(readFileSync(fixture, 'utf8'))))
    expect(accumulator.apply(update)).toEqual({ kind: 'applied', created: true });
  const messages = convert([...accumulator.itemsInOrder]);
  expect(messages.map(({ id }) => id)).toEqual(['compaction', 'exec']);
  const answer = messages[1]!;
  expect(answer.content).toMatchObject([
    { type: 'tool-call', toolCallId: 'exec', result: 'fixture' },
    { type: 'text', text: 'Final answer' },
  ]);
  expect(answer.status?.type).not.toBe('running');
  const { partSources } = answer.metadata?.custom?.mainframe as MainframeMessageMeta;
  expect(partSources).toMatchObject({
    0: [{ presentation: { state: 'completed' } }],
    1: [{ streaming: false, presentation: { phase: 'final_answer', state: 'completed', finalEligible: true } }],
  });
});
