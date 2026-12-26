import { expect, it, vi } from 'vitest';
import { stamp, stamped } from '@qlan-ro/mainframe-client-core/test/turn-fixtures';
import { createChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { useComposerSegments } from '../../chat/composer/segments/segment-store';
import { MAX_CHARS, readMainChat } from '../main-chat-text';
import { prepareSideChat } from '../side-chat-context';
import { registerSideChat } from '../side-chat-ids';

const parent = vi.hoisted(() => ({
  getState: vi.fn(),
  liveHistory: { hasMore: false } as { hasMore: boolean; floorItemId?: string },
  load: vi.fn(),
  copyHistory: vi.fn(),
}));
vi.mock('../../sessions/runtime/chat-controller-registry', () => ({ chatControllerRegistry: { get: () => parent } }));
it('attaches only finished replies and lets the user remove the conversation without losing the selection', async () => {
  parent.getState.mockReturnValue({
    ...createChatThreadState('p'),
    loadState: { type: 'ready' },
    runState: { type: 'running' },
    messages: [
      { role: 'user', id: 'u', content: 'Question' },
      {
        role: 'assistant',
        id: 'a',
        content: 'Answer',
        createdAt: new Date(2026, 0, 5, 11, 41),
        metadata: { custom: { mainframe: stamped([stamp('1', 'answer')]) } },
      },
      { role: 'user', id: 'u2', content: 'Next' },
      {
        role: 'assistant',
        id: 'a2',
        content: 'Writing',
        metadata: { custom: { mainframe: stamped([stamp('2', 'answer')]) } },
        status: { type: 'running' },
      },
    ],
  });
  const attach = await prepareSideChat('p', 'Selected');
  registerSideChat('s', 'p');
  attach('s');
  const draft = () => useComposerSegments.getState().byThread.s!;
  expect(draft().committed.map((s) => s.quote)).toEqual(['The main chat so far\n\nYou: Question\n\nAssistant: Answer']);
  expect(draft().committed[0]!.source).toMatch(/^Up to 11:41/);
  useComposerSegments.getState().dismiss('s', draft().committed[0]!.id);
  expect(draft().committed).toEqual([]);
  expect(draft().liveQuote?.text).toBe('Selected');
  (await prepareSideChat('p'))('s');
  expect(draft().committed).toEqual([]);
});

const answered = (n: number, answer: string) => [
  { role: 'user', id: `u${n}`, content: `Ask ${n}` },
  {
    role: 'assistant',
    id: `a${n}`,
    content: answer,
    metadata: { custom: { mainframe: stamped([stamp(`${n}`, 'answer')]) } },
  },
];
const wire = (n: number, answer: string) =>
  [
    ['user_message', `u${n}`, `Ask ${n}`],
    ['agent_message', `a${n}`, answer],
  ].map(([sessionUpdate, messageId, text]) => ({
    sessionUpdate,
    messageId,
    content: [{ type: 'text', text }],
    _meta: {
      '_mainframe.dev': {
        containerId: messageId,
        turn: { id: `${n}`, part: 0, role: sessionUpdate === 'user_message' ? 'prompt' : 'answer' },
      },
    },
  }));

it('reads the messages above the loaded ones on a copy, and stops at the limit', async () => {
  parent.getState.mockReturnValue({
    ...createChatThreadState('p'),
    loadState: { type: 'ready' },
    messages: answered(9, 'Newest'),
  });
  parent.liveHistory = { hasMore: true, floorItemId: 'u9' };
  parent.copyHistory.mockImplementation(async (until: string) => {
    const n = Number(until.slice(1)) - 1;
    return {
      updates: wire(n, `Reply ${n} ${'x'.repeat(15_000)}`),
      hasBefore: true,
      hasAfter: true,
      firstItemId: `u${n}`,
    };
  });
  (await prepareSideChat('p'))('long');
  const quote = useComposerSegments.getState().byThread.long!.liveQuote!.text;
  expect(quote.match(/Ask \d|Reply \d|Newest/g)).toEqual(['Ask 7', 'Reply 7', 'Ask 8', 'Reply 8', 'Ask 9', 'Newest']);
  expect(quote).toMatch(/^The main chat so far \(latest part\)/);
  expect(quote.length).toBeLessThan(41_000);
  expect(parent.copyHistory).toHaveBeenCalledTimes(3);
});

const read = (messages: object[]) => {
  parent.liveHistory = { hasMore: false };
  parent.getState.mockReturnValue({ ...createChatThreadState('p'), loadState: { type: 'ready' }, messages });
  return readMainChat(parent as never);
};
const COMPACTED = { role: 'system', id: 'c', content: '', metadata: { custom: { mainframe: { isCompacted: true } } } };

it.each<[string, object[], string]>([
  ['nothing of an empty chat', [], ''],
  ['nothing of a chat without a finished reply', [{ role: 'user', id: 'u', content: 'Hi' }], ''],
  [
    'both sides of a compaction, and not the compaction',
    [...answered(1, 'Before'), COMPACTED, ...answered(2, 'After')],
    'You: Ask 1\n\nAssistant: Before\n\nYou: Ask 2\n\nAssistant: After',
  ],
])('brings %s', async (_what, messages, text) => {
  expect(await read(messages)).toMatchObject({ text, cut: false });
});

it('stays within the limit with the space between messages counted, and never cuts a character in half', async () => {
  const short = await read(Array.from({ length: 4000 }, (_, n) => answered(n, 'ok')).flat());
  expect(short.cut).toBe(true);
  expect(short.text.length).toBeLessThanOrEqual(MAX_CHARS);
  expect(short.text.endsWith('You: Ask 3999\n\nAssistant: ok')).toBe(true);

  const prefix = 'Assistant: '.length;
  const long = await read(answered(1, 'x'.repeat(MAX_CHARS - prefix - 1) + '🙂🙂'));
  expect(long.text.length).toBe(MAX_CHARS - 1);
  expect(long.text.endsWith('x')).toBe(true);
});
