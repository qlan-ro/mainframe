/** A bot's answer in a session's transcript: its place, also after the app reopens, and its links. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { ThreadMessage } from '@assistant-ui/react';
import type { BotDirectory, HomeConsult } from '@qlan-ro/mainframe-types';
import { createChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useBotMentions } from '@/features/chat/composer/bot-mentions';
import type { AcpChatController } from '@/features/chat/controller/acp-chat-controller';
import { assistant, text, TurnFixture, user } from '@/features/chat/messages/turn/__tests__/fixtures';
import { chatControllerRegistry } from '@/features/sessions/runtime/chat-controller-registry';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { projectBots } from '@/lib/api/project-bots';
import { resetBotDirectories } from '../../bot-directory';
import { BotExchange } from '../BotExchange';
import { ConsultScope } from '../ConsultScope';
import { useExchangeAnchors } from '../exchange-anchors';
import { addRemoteBot } from '../../placement/placement-store';

const chat = vi.hoisted(() => ({ older: false }));
vi.mock('@/lib/api/project-bots', () => ({ projectBots: { list: vi.fn(), consults: vi.fn(), consult: vi.fn() } }));
vi.mock('@/features/chat/runtime/use-active-thread-id', () => ({ useActiveThreadId: () => 'session' }));
vi.mock('@/features/chat/runtime/chat-extras', async (original) => {
  const state = { ...createChatThreadState('session'), chatConfig: { id: 'session', projectId: 'p' } };
  return {
    ...(await original<typeof import('@/features/chat/runtime/chat-extras')>()),
    useChatExtrasSelector: (select: (extras: unknown) => unknown) =>
      select({ state: { ...state, historyWindow: { hasMore: chat.older, loading: false } } }),
  };
});
vi.mock('../use-local-result', () => ({
  useLocalResult: (id: string) => ({ result: { answer: `Answer in ${id}`, settled: true }, running: false }),
}));
vi.mock('../../placement/remote-answer', () => ({
  useRemoteAnswer: () => ({
    answer: '[app](http://localhost:3000), [plan](docs/plan.md) and [docs](https://x.dev/a)',
    settled: true,
  }),
}));

const FIRST = [user('Draft the invite', 'q1'), assistant([text('Here is a draft')], 'a1')];
const LATER = [...FIRST, user('Shorten it', 'q2'), assistant([text('Shortened')], 'a2')];
const bots = [
  { id: 'coordinator', name: 'Coordinator', chatId: 'home', coordinator: true, shared: false },
  { id: 'finch', name: 'Finch', chatId: null, coordinator: false, shared: false, face: 'dash' },
];
const api = vi.mocked(projectBots);
const consult: HomeConsult = { botId: 'finch', name: 'Finch', chatId: 'c1', question: 'Which date?' };

beforeEach(() => {
  chat.older = false;
  localStorage.clear();
  resetBotDirectories();
  useExchangeAnchors.setState({ bySession: {} });
  api.list.mockResolvedValue({ bots } as unknown as BotDirectory);
  api.consults.mockResolvedValue([]);
  api.consult.mockResolvedValue({ chatId: 'c1' });
});

function Ask() {
  const mentions = useBotMentions();
  return mentions && <button onClick={() => void mentions.onConsult('finch', 'Which date?')}>Ask Finch</button>;
}

let roots = 0;
function open(messages: ThreadMessage[]) {
  const state = { ...createChatThreadState('session'), messages };
  vi.spyOn(chatControllerRegistry, 'get').mockReturnValue({
    getState: () => state,
    subscribeState: () => () => undefined,
  } as unknown as AcpChatController);
  const rootId = `placement-${++roots}`;
  const tree = (shown: ThreadMessage[]) => (
    <DaemonPortProvider port={1}>
      <ConsultScope conversation="session">
        <Ask />
        <TurnFixture rootId={rootId} messages={shown} />
      </ConsultScope>
    </DaemonPortProvider>
  );
  const view = render(tree(messages));
  return { show: (shown: ThreadMessage[]) => view.rerender(tree(shown)) };
}

/** The message whose row the answer sits in, below its text. */
const answeredUnder = () =>
  screen.getByText('Answer in c1').closest('[data-message-id]')?.getAttribute('data-message-id');

const shownFace = () => screen.getByTestId('bot-exchange-c1').querySelector('img')?.dataset.face;

it('keeps an answer under the reply it was asked after, also once the app reopens', async () => {
  const { show } = open(FIRST);
  fireEvent.click(await screen.findByText('Ask Finch'));
  expect(await screen.findByText('Answer in c1')).toBeVisible();
  expect(shownFace()).toBe('dash');
  expect(api.consult.mock.calls[0]![3]).toMatchObject({ homeChatId: 'session', messageId: 'a1' });
  show(LATER);
  expect(answeredUnder()).toBe('a1');

  cleanup();
  resetBotDirectories();
  useExchangeAnchors.setState({ bySession: {} });
  api.list.mockResolvedValue({ bots: [bots[0], { ...bots[1], id: 'wren', name: 'Wren' }] } as unknown as BotDirectory);
  api.consults.mockResolvedValue([{ ...consult, face: 'nova', messageId: 'a1' }]);
  open(LATER);
  await screen.findByText('Answer in c1');
  expect(shownFace()).toBe('nova');
  expect(answeredUnder()).toBe('a1');
});

it('keeps the place on this device for an answer whose worker doesn’t', async () => {
  open(FIRST);
  fireEvent.click(await screen.findByText('Ask Finch'));
  await screen.findByText('Answer in c1');
  cleanup();
  await useExchangeAnchors.persist.rehydrate();
  api.consults.mockResolvedValue([{ ...consult, face: 'nova' }]);
  open(LATER);
  await screen.findByText('Answer in c1');
  // The bot got another face since that answer was read.
  await waitFor(() => expect(shownFace()).toBe('dash'));
  expect(answeredUnder()).toBe('a1');
});

it.each([
  ['after a prompt, under the reply it gets', 'q2', false, ['Shorten it', 'Answer in c1']],
  ['before the first message, at the start', undefined, false, ['Answer in c1', 'Draft the invite']],
  ['about a message not loaded yet, nowhere', 'earlier', true, null],
])('places a question asked %s', async (_when, messageId, older, expected) => {
  chat.older = older;
  api.consults.mockResolvedValue([{ ...consult, messageId }]);
  open(LATER);
  await screen.findByText('Ask Finch');
  await waitFor(() => expect(api.consults).toHaveBeenCalled());
  if (!expected) return expect(screen.queryByText('Answer in c1')).toBeNull();
  await screen.findByText('Answer in c1');
  const seen = screen.getByTestId('chat-transcript').textContent!;
  const [first, second] = expected.map((piece) => seen.indexOf(piece));
  expect(first).toBeGreaterThanOrEqual(0);
  expect(second).toBeGreaterThan(first!);
});

it('shows the face this device knows for a bot elsewhere when its answer comes without one', async () => {
  const bot = { workerId: 'studio', projectId: 'sp', botId: 'finch', name: 'Finch', face: 'sunny' } as const;
  addRemoteBot({ workerId: 'local', projectId: 'p' }, bot);
  api.consults.mockResolvedValue([{ ...consult, messageId: 'a1' }]);
  open(LATER);
  await screen.findByText('Answer in c1');
  expect(shownFace()).toBe('sunny');
});

it('links only the web pages of an answer from another worker', () => {
  const link = { workerId: 'studio', projectId: 'sp', homeChatId: 'home', botId: 'finch', chatId: 'c1' };
  render(
    <DaemonPortProvider port={1}>
      <TooltipProvider>
        <BotExchange consult={{ ...consult, link }} />
      </TooltipProvider>
    </DaemonPortProvider>,
  );
  expect(screen.getAllByRole('link').map((anchor) => anchor.textContent)).toEqual(['docs']);
  expect(screen.getByText(/docs\/plan\.md/)).toBeVisible();
});
