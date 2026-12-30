import { expect, it, onTestFinished, vi } from 'vitest';
import { stamp, stamped } from '@qlan-ro/mainframe-client-core/test/turn-fixtures';
import { createChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { draftItemsOf, useDraftContent } from '../../chat/composer/draft-content/draft-content-store';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { storeDeletes, type PendingDelete } from '../../undo-delete/pending';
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

const work = vi.hoisted(() => ({ replies: 0, turns: 0 }));
vi.mock('@qlan-ro/mainframe-client-core/transcript/view-model/turn/turn-units', async (original) => {
  const units = await original<typeof import('@qlan-ro/mainframe-client-core/transcript/view-model/turn/turn-units')>();
  const messageUnits: typeof units.messageUnits = (message, scope) => {
    if (message.role === 'assistant') work.replies += 1;
    return units.messageUnits(message, scope);
  };
  return { ...units, messageUnits };
});
vi.mock('@qlan-ro/mainframe-client-core/transcript/view-model/turn/turn-roles', async (original) => {
  const roles = await original<typeof import('@qlan-ro/mainframe-client-core/transcript/view-model/turn/turn-roles')>();
  const turnChildren: typeof roles.turnChildren = (...args) => ((work.turns += 1), roles.turnChildren(...args));
  return { ...roles, turnChildren };
});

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
  const draft = () => quotesOf('s');
  expect(draft().map((s) => s.quote)).toEqual([
    expect.stringMatching(/^The main chat so far, up to 11:41.*\n\nYou: Question\n\nAssistant: Answer$/),
    'Selected',
  ]);
  expect(draft()[0]!.source).toMatch(/^Up to 11:41/);
  useDraftContent.getState().remove('s', draft()[0]!.id);
  (await prepareSideChat('p'))('s');
  expect(draft().map((s) => s.quote)).toEqual(['Selected']);
});

it('attaches the main chat to a new side chat while the old one is being discarded', async () => {
  const state = createChatThreadState('p');
  parent.getState.mockReturnValue({
    ...state,
    chatConfig: { sideChatId: 'old' },
    loadState: { type: 'ready' },
    messages: answered(1, 'Answer'),
  });
  (await prepareSideChat('p'))('beside');
  expect(quotesOf('beside')).toEqual([]);
  storeDeletes([{ id: 'd', kind: 'side-chat', worker: getActiveDaemon().id, scope: 'p', key: 'old' } as PendingDelete]);
  onTestFinished(() => storeDeletes([]));
  (await prepareSideChat('p'))('new');
  expect(quotesOf('new').map(({ quote }) => quote)).toEqual([expect.stringContaining('Assistant: Answer')]);
});

const quotesOf = (id: string) => draftItemsOf(id).flatMap((item) => (item.kind === 'quote' ? [item] : []));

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
  const quote = quotesOf('long')[0]!.quote;
  expect(quote.match(/Ask \d|Reply \d|Newest/g)).toEqual(['Ask 7', 'Reply 7', 'Ask 8', 'Reply 8', 'Ask 9', 'Newest']);
  expect(quote).toMatch(/^The main chat so far \(latest part\)/);
  expect(quote.length).toBeLessThan(41_000);
  expect(parent.copyHistory).toHaveBeenCalledTimes(3);
});

it('works out each turn once, however many pages it reads', async () => {
  const loaded = answered(999, 'Newest');
  parent.getState.mockReturnValue({ ...createChatThreadState('p'), loadState: { type: 'ready' }, messages: loaded });
  parent.liveHistory = { hasMore: true, floorItemId: 'u999' };
  parent.copyHistory.mockImplementation(async (until: string) => {
    const last = Number(until.slice(1));
    const page = Array.from({ length: 20 }, (_, index) => last - 20 + index);
    return { updates: page.flatMap((n) => wire(n, `Reply ${n}`)), hasBefore: true, firstItemId: `u${page[0]}` };
  });
  Object.assign(work, { replies: 0, turns: 0 });
  const { text, cut } = await readMainChat(parent as never);
  expect(text.match(/Reply \d+/g)).toHaveLength(100);
  expect(cut).toBe(true);
  expect(work).toEqual({ replies: 101, turns: 101 });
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
