/** Accumulated items → messages: which items fold together, each container's role and meta, and what converts again. */
import { expect, it, onTestFinished, vi } from 'vitest';
import type { ContentBlock, TurnItemMeta } from '@qlan-ro/mainframe-types';
import {
  AcpItemAccumulator,
  type AccumulatedItem,
} from '@qlan-ro/mainframe-client-core/transcript/view-model/acp-item-accumulator';
import { entityKey } from '@qlan-ro/mainframe-client-core/transcript/view-model/entity-key';
import type { TranscriptMessageLike } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import { SANDBOX_CAPTURE_SENTINEL } from '@qlan-ro/mainframe-client-core/transcript/markers/message-markers';
import { normalizeMessage } from '../aui-bridge';
import { convertAcpItems, TranscriptConverter } from '../convert-acp-item';
import { streamingTailChunk, streamingTailCreate, transcriptFrames } from '../../__tests__/transcript-fixture';
import { call, callPart, convert, createdAt, image, message, meta, text, textPart, thought } from './acp-items';

const turn = (role: TurnItemMeta['role'], more: Partial<TurnItemMeta> = {}): TurnItemMeta => ({
  id: 'turn:u1',
  part: 0,
  role,
  ...more,
});
const custom = (mainframe: object) => ({ metadata: { custom: { mainframe } } });

it('folds the items of each container into one message, parts in item order', () => {
  const stamps: Record<string, Date> = {
    [entityKey('agent_message', 'm2')]: new Date(2),
    [entityKey('tool_call', 'solo')]: new Date(3),
  };
  const items = [
    message('m1', 'first', { containerId: 'c1' }),
    call(
      't1',
      { containerId: 'c1', timestamp: '2026-08-28T00:00:05.000Z' },
      { title: 'Read', rawInput: { file_path: '/a' } },
    ),
    message('m2', 'other', { containerId: 'c2', messageMeta: { cost_usd: 0.42, turnDurationMs: 5120 } }),
    message('m1-1', 'second', { containerId: 'c1' }),
    call('t2', { containerId: 'c2' }),
    thought('th1', 'thinking', { containerId: 'c1' }),
    call('solo'),
  ];
  const converted = convertAcpItems(items, (key) => stamps[key]!);
  const keyed = (...partKeys: string[]) => custom({ partKeys }).metadata;
  expect(converted.map(({ metadata }) => metadata)).toEqual([
    keyed('m1#0', 't1#call', 'm1-1#0', 'th1#thought'),
    keyed('m2#0', 't2#call'),
    keyed('solo#call'),
  ]);
  expect(converted.map(({ metadata: _, ...message }) => message)).toEqual([
    {
      role: 'assistant',
      id: 'c1',
      createdAt: new Date('2026-08-28T00:00:05.000Z'),
      content: [
        textPart('m1', 'first'),
        { ...callPart('t1'), toolName: 'Read', args: { file_path: '/a' } },
        textPart('m1-1', 'second'),
        { type: 'reasoning', text: 'thinking' },
      ],
    },
    // No cost or duration: the daemon sums them over the whole turn (`turn.facts`, todo #467).
    { role: 'assistant', id: 'c2', createdAt: new Date(2), content: [textPart('m2', 'other'), callPart('t2')] },
    { role: 'assistant', id: 'solo', createdAt: new Date(3), content: [callPart('solo')] },
  ]);
});

const complete = { type: 'complete' };
const pdf = { name: 'doc.pdf', kind: 'file', sizeBytes: 9000, mediaType: 'application/pdf' };
const shot = { name: 'shot.png', kind: 'image' };
const file = (name: string, contentType: string) => ({
  id: name,
  type: 'file',
  name,
  contentType,
  content: [],
  status: complete,
});
const picture = { type: 'image', image: 'data:image/png;base64,AAAA' };
const capture = '\n> **Preview captures**\n> - `element1` — selector `nav > .x`\n\nfix the spacing';

it.each<[string, ContentBlock[], object, object]>([
  ['an image', [text('hi'), image('AAAA')], {}, { content: [text('hi'), picture] }],
  [
    'a sandbox capture',
    [text(SANDBOX_CAPTURE_SENTINEL + capture), image('AAAA')],
    {},
    {
      content: [text('fix the spacing')],
      attachments: [
        {
          id: 'element1.png',
          type: 'image',
          name: 'element1.png',
          contentType: 'image/png',
          content: [picture],
          status: complete,
        },
      ],
      ...custom({ captures: [{ label: 'element1', imageName: 'element1.png', selector: 'nav > .x' }] }),
    },
  ],
  [
    'files known from both previews and the replayed text',
    [text('look')],
    { messageMeta: { attachments: [pdf, shot], attachedFiles: [{ name: 'doc.pdf' }, { name: 'extra.log' }] } },
    {
      content: [text('look')],
      attachments: [file('doc.pdf', 'application/pdf'), file('extra.log', 'application/octet-stream')],
      ...custom({ attachmentPreviews: [pdf, shot] }),
    },
  ],
  [
    'a command, a turn stamp and malformed meta',
    [text('go')],
    {
      turn: turn('prompt', { facts: { end: 'finished' } }),
      messageMeta: {
        queued: true,
        cleanText: 'go',
        command: { name: 'plan', userText: 'go' },
        error: 1,
        pending: 'yes',
      },
    },
    {
      content: [text('go')],
      ...custom({
        turn: turn('prompt', { facts: { end: 'finished' } }),
        cleanText: 'go',
        command: { name: 'plan', userText: 'go' },
      }),
    },
  ],
  [
    'a review comment',
    [text('Diff of `app/globals.css`\n\nAt line 43:\n```\n--mf-app-bg: #f4f4f2;\n```\ntoo bright')],
    {},
    {
      content: [text('')],
      ...custom({
        reviewComment: {
          file: 'app/globals.css',
          comments: [{ start: 43, code: '--mf-app-bg: #f4f4f2;', body: 'too bright' }],
        },
      }),
    },
  ],
])('converts a prompt with %s', (_name, content, fields, expected) => {
  expect(convert([message('u1', content, fields, { role: 'user' })])).toEqual([
    { role: 'user', id: 'u1', createdAt, ...expected },
  ]);
});

const skill = {
  skillLoaded: { skillName: 'x', path: '/y', content: 'z' },
  turn: turn('marker', { absorbedBy: ['s'] }),
};
const uncounted = {
  isCompacted: true,
  actionable: false,
  compaction: {
    origin: 'idle',
    requestId: 'idle-compact:chat:run',
    sessionGeneration: 'session-1',
    commandUuid: 'internal-command',
    vendorId: 'vendor-id',
  },
};
const counted = { ...uncounted, compaction: { ...uncounted.compaction, beforeTokens: 197000, afterTokens: 19000 } };

it.each<[string, string, object, TranscriptMessageLike['role'], string, object?]>([
  ['a skill note', 'note', { kind: 'system', ...skill }, 'system', 'note', skill],
  ['an idle compaction', '', { kind: 'system', ...counted }, 'system', '', counted],
  ['an idle compaction without token counts', '', { kind: 'system', ...uncounted }, 'system', '', uncounted],
  ['a system message with nothing to say', '', { kind: 'system' }, 'system', ''],
  [
    'an error that names itself',
    'raw text',
    { kind: 'error', errorText: 'CLI died', turn: turn('work') },
    'assistant',
    'CLI died',
    { errorText: 'CLI died', turn: turn('work') },
  ],
  ['an error told by its text', 'crashed', { kind: 'error' }, 'assistant', 'crashed', { errorText: 'crashed' }],
  ['a blank error', '  ', { kind: 'error' }, 'assistant', 'An error occurred', { errorText: 'An error occurred' }],
  ['an empty error', '', { kind: 'error' }, 'assistant', 'An error occurred', { errorText: 'An error occurred' }],
  ['an empty reply', '', {}, 'assistant', ''],
])('converts %s, live or replayed', (_name, content, fields, role, shown, mainframe) => {
  for (const origin of ['live', 'replay'] as const)
    expect(convert([message('m', content ? content : [], fields, { origin })]), origin).toEqual([
      { role, id: 'm', createdAt, content: [text(shown)], ...(mainframe && custom(mainframe)) },
    ]);
});

it.each([
  ['streaming', { streaming: true }, undefined, 'running'],
  ['replayed', {}, 'replay', 'complete'],
  ['replayed and still streaming', { streaming: true }, 'replay', 'running'],
  ['live, settled', {}, 'live', undefined],
] as const)(
  'gives only the text of a %s item its status, and the message only a running one',
  (_, fields, origin, type) => {
    const inContainer = { containerId: 'c1' };
    const items = [
      message('m1', 'before the tool', inContainer),
      call('t1', inContainer),
      message('m2', 'after the tool', { ...inContainer, ...fields }, { origin }),
    ];
    expect(convert(items)).toEqual([
      {
        role: 'assistant',
        id: 'c1',
        createdAt,
        content: [
          textPart('m1', 'before the tool'),
          callPart('t1'),
          { ...textPart('m2', 'after the tool'), status: type && { type } },
        ],
        status: type === 'running' ? { type } : undefined,
        ...custom({ partKeys: ['m1#0', 't1#call', 'm2#0'] }),
      },
    ]);
  },
);

it('stamps a reply with its first item’s turn and each part with its own, also past a dropped blank part', () => {
  const opens = turn('work', { facts: { durationMs: 900 } });
  const failed = turn('work', { outcome: 'failed' });
  const answer = turn('answer');
  const [reply] = convert([
    thought('th', ' ', { containerId: 'c1', turn: opens }),
    call('call', { containerId: 'c1', turn: failed }),
    message('m', [text('One'), text('Two')], { containerId: 'c1', turn: answer }),
  ]);
  expect(reply).toMatchObject(custom({ turn: opens, partTurns: [opens, failed, answer, answer] }));
  const normalized = normalizeMessage(reply!);
  expect(normalized.content.map((part) => part.type)).toEqual(['tool-call', 'text', 'text']);
  expect(normalized).toMatchObject(custom({ turn: opens, partTurns: [failed, answer, answer] }));
});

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
