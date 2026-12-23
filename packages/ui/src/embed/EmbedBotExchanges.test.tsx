/** On the phone: a coordinator's proposal is answered in its chat, and the bot's answer opens as its own screen. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { BotDirectory, HandoffProposal } from '@qlan-ro/mainframe-types';
import { createChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import type { AcpChatController } from '@/features/chat/controller/acp-chat-controller';
import { assistant, text, TurnFixture, user } from '@/features/chat/messages/turn/__tests__/fixtures';
import { NativeSessionNavigation } from '@/features/chat/thread/native-session-navigation';
import { resetBotDirectories } from '@/features/projects/bot-directory';
import { setRulesSource } from '@/features/projects/turn-context';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { projectBots } from '@/lib/api/project-bots';
import { EmbedBotExchanges } from './EmbedBotExchanges';

const page = vi.hoisted(() => ({ state: {} as object }));
vi.mock('@/features/chat/runtime/chat-extras', async (original) => ({
  ...(await original<object>()),
  useChatExtrasSelector: (select: (extras: unknown) => unknown) => select(page),
}));
vi.mock('@/lib/api/project-bots', () => ({
  projectBots: { list: vi.fn(), consults: vi.fn(), handoffs: vi.fn(), decideHandoff: vi.fn() },
}));
vi.mock('@/features/projects/consults/use-local-result', () => ({
  useLocalResult: (id: string) => ({ result: { answer: `Answer in ${id}`, settled: true }, running: false }),
}));
vi.mock('@/features/chat/messages/AssistantForkAction', () => ({ AssistantForkAction: () => null }));

const api = vi.mocked(projectBots);
const proposal: HandoffProposal = {
  id: 'h1',
  botId: 'finch',
  name: 'Finch',
  question: 'Which date?',
  status: 'pending',
  chatId: null,
};
const messages = [user('Plan the launch', 'q1'), assistant([text('Finch should check')], 'a1')];
const open = vi.fn();
let roots = 0;

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  resetBotDirectories();
  const bots = [
    { id: 'atlas', name: 'Atlas', chatId: 'home', coordinator: true },
    { id: 'finch', name: 'Finch', chatId: null, coordinator: false },
  ];
  api.list.mockResolvedValue({ bots } as unknown as BotDirectory);
  api.consults.mockResolvedValue([]);
  api.handoffs.mockResolvedValue([proposal]);
});

function show(chatId: string, chat: object = {}) {
  const state = {
    ...createChatThreadState(chatId),
    messages,
    chatConfig: { id: chatId, adapterId: 'claude', projectId: 'p', ...chat },
  } as unknown as ReturnType<AcpChatController['getState']>;
  page.state = state;
  render(
    <DaemonPortProvider port={31415}>
      <NativeSessionNavigation.Provider value={open}>
        <EmbedBotExchanges controller={{ getState: () => state }}>
          <TurnFixture rootId={`embed-${++roots}`} messages={messages} />
        </EmbedBotExchanges>
      </NativeSessionNavigation.Provider>
    </DaemonPortProvider>,
  );
}

it('answers the coordinator’s proposal and shows what the bot said after the last message', async () => {
  api.decideHandoff.mockResolvedValue({ ...proposal, status: 'approved', chatId: 'c1', messageId: 'a1' });
  show('home');
  expect(await screen.findByText('Atlas proposes asking Finch')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Approve once' }));
  expect(await screen.findByText('Answer in c1')).toBeVisible();
  expect(api.decideHandoff).toHaveBeenCalledWith(31415, 'p', 'h1', 'approve', { homeChatId: 'home', messageId: 'a1' });
  expect(screen.queryByText('Atlas proposes asking Finch')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Open Finch’s session' }));
  expect(open).toHaveBeenCalledWith('c1', 'consult');
});

it('starts an approved proposal with the rules the phone read, and not without them', async () => {
  const read = vi.fn().mockRejectedValueOnce(new Error('Couldn’t load the project instructions.'));
  setRulesSource(read);
  read.mockResolvedValue({ projectInstructions: '' });
  api.decideHandoff.mockResolvedValue({ ...proposal, status: 'approved', chatId: 'c1', messageId: 'a1' });
  show('home');
  const approve = await screen.findByRole('button', { name: 'Approve once' });
  fireEvent.click(approve);
  await waitFor(() => expect(read).toHaveBeenCalledOnce());
  await waitFor(() => expect(approve).toBeEnabled());
  expect(api.decideHandoff).not.toHaveBeenCalled();
  fireEvent.click(approve);
  await waitFor(() => expect(api.decideHandoff).toHaveBeenCalled());
  expect(api.decideHandoff.mock.lastCall![4]).toMatchObject({ homeChatId: 'home', projectInstructions: '' });
});

it('shows an ordinary session what it asked, and no proposals', async () => {
  api.consults.mockResolvedValue([
    { botId: 'finch', name: 'Finch', chatId: 'c0', question: 'Is it ready?', messageId: 'a1' },
  ]);
  show('session');
  expect(await screen.findByText('Answer in c0')).toBeVisible();
  expect(api.handoffs).not.toHaveBeenCalled();
});

it('asks nothing in a session without a project', () => {
  show('loose', { noProject: true });
  expect(api.list).not.toHaveBeenCalled();
});
