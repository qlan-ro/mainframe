import { stamp, stamped } from '@qlan-ro/mainframe-client-core/test/turn-fixtures';
import { createChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { BotDirectory, ProjectBot } from '@qlan-ro/mainframe-types';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { useBotMentions } from '@/features/chat/composer/bot-mentions';
import { resetBotDirectories } from '../bot-directory';
import { BotWorkspace } from '../BotWorkspace';

const fake = vi.hoisted(() => ({
  chat: 'home',
  attached: new Set<string>(),
  open: vi.fn(),
  consults: vi.fn(),
  list: vi.fn(),
  consult: vi.fn(),
  save: vi.fn(),
  folders: vi.fn(),
  handoffs: vi.fn(),
  decideHandoff: vi.fn(),
  cancel: vi.fn(),
  running: new Set<string>(),
}));
vi.mock('@/lib/api/project-bots', () => ({ projectBots: fake }));
vi.mock('@/lib/api/artifacts', () => ({ listArtifactDrafts: async () => [{ id: 'draft', title: 'Private brief' }] }));
vi.mock('@/lib/api/projects', () => ({ getProjectFolders: fake.folders }));
vi.mock('@/features/chat/runtime/chat-extras', () => ({
  isRunningFromState: (state: { chatId: string }) => fake.running.has(state.chatId),
  useChatExtrasSelector: (select: (extras: unknown) => unknown) =>
    select({ state: { chatConfig: { id: fake.chat, projectId: 'p', noProject: fake.chat.startsWith('scratch') } } }),
}));
vi.mock('../../sessions/use-projects', () => ({
  useProjects: () => ({ projects: [{ id: 'p', name: 'Northwind', path: '/studio/northwind', kind: 'path' }] }),
}));
vi.mock('../../sessions/new-thread/use-project-tasks', () => ({
  useProjectTasks: () => ({ state: 'ready', tasks: [] }),
}));
vi.mock('../../sessions/runtime/use-thread-items', () => ({ useThreadItems: () => [] }));
vi.mock('@assistant-ui/react', async (original) => ({
  ...(await original<typeof import('@assistant-ui/react')>()),
  useAui: () => ({ threads: {} }),
}));
vi.mock('@/lib/session-nav', () => ({ openSessionById: fake.open }));
vi.mock('@/features/sessions/runtime/use-chat-controller', () => ({
  useChatController: (id: string) => {
    const state = {
      ...createChatThreadState(id),
      messages: [
        {
          id: 'q',
          role: 'user',
          content: 'Internal prompt with attached content',
          metadata: { custom: { mainframe: stamped([stamp(id, 'prompt')]) } },
        },
        {
          id: 'a',
          role: 'assistant',
          content: `Answer in ${id}`,
          metadata: { custom: { mainframe: stamped([stamp(id, 'answer')]) } },
        },
      ],
    };
    return {
      getState: () => state,
      subscribeState: () => () => {},
      subscribeLive: () => () => {},
      load: async () => {},
      cancel: async () => fake.cancel(id),
      holdActive: () => {
        fake.attached.add(id);
        return () => fake.attached.delete(id);
      },
    };
  },
}));

const bot: ProjectBot = {
  id: 'finch',
  chatId: 'specialist',
  name: 'Finch',
  coordinator: false,
  instructions: '',
  adapterId: 'codex',
  model: null,
  shared: false,
  skills: [],
  delegation: 'ask',
};
const directory: BotDirectory = {
  revision: 3,
  projectInstructions: 'Team',
  myInstructions: 'Private',
  bots: [{ ...bot, id: 'atlas', chatId: 'home', name: 'Atlas', coordinator: true }, bot],
};
function Child() {
  const context = useBotMentions();
  return context ? (
    <button onClick={() => void context.onConsult('finch', 'Which date?').catch(() => undefined)}>
      Ask {context.bots.map((b) => b.name).join(',')}
    </button>
  ) : (
    <span>Ordinary chat</span>
  );
}
function app() {
  return (
    <DaemonPortProvider port={42231}>
      <BotWorkspace conversation={fake.chat}>
        <Child />
      </BotWorkspace>
    </DaemonPortProvider>
  );
}
beforeEach(() => {
  fake.chat = 'home';
  fake.consults.mockResolvedValue([]);
  fake.handoffs.mockResolvedValue([]);
  fake.list.mockResolvedValue(directory);
  fake.folders.mockResolvedValue([]);
});
afterEach(() => {
  vi.resetAllMocks();
  fake.running.clear();
  resetBotDirectories();
});

it('keeps the overview alongside Home and leaves direct specialist sessions separate', async () => {
  const { rerender } = render(app());
  await screen.findByText('Ask Finch');
  expect(await screen.findByText('Private brief')).toBeVisible();
  expect(screen.getByText('Needs attention')).toBeVisible();
  fake.chat = 'specialist';
  rerender(app());
  expect(screen.getByRole('region', { name: 'Conversation with Finch' })).toBeVisible();
  expect(screen.queryByText('Needs attention')).not.toBeInTheDocument();
  expect(screen.queryByText('Ask Finch')).not.toBeInTheDocument();
  fake.chat = 'regular';
  rerender(app());
  expect(screen.queryByTestId('bot-workspace')).not.toBeInTheDocument();
  expect(screen.getByText('Ordinary chat')).toBeVisible();
});

it('keeps a failed edit in place and saves both scopes using the original revision', async () => {
  fake.save.mockRejectedValueOnce(new Error('Revision changed')).mockResolvedValueOnce(directory);
  render(app());
  fireEvent.click(await screen.findByLabelText('Project settings'));
  const input = screen.getByLabelText('Project instructions');
  fireEvent.change(input, { target: { value: 'Use British spelling' } });
  fireEvent.click(screen.getByText('Save instructions'));
  await screen.findByText('Revision changed');
  expect(input).toHaveValue('Use British spelling');
  expect(fake.save).toHaveBeenCalledWith(42231, 'p', {
    revision: 3,
    projectInstructions: 'Use British spelling',
    myInstructions: 'Private',
  });
});
it('does not send if a specialist became shared after selection', async () => {
  render(app());
  const ask = await screen.findByText('Ask Finch');
  fake.list.mockResolvedValueOnce({ ...directory, bots: [{ ...bot, shared: true }] });
  fireEvent.click(ask);
  await waitFor(() => expect(fake.list).toHaveBeenCalledTimes(2));
  expect(fake.consult).not.toHaveBeenCalled();
});
it('retries the same request after a lost response and leaves the overview visible', async () => {
  fake.consult.mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ chatId: 'child' });
  render(app());
  const ask = await screen.findByText('Ask Finch');
  fireEvent.click(ask);
  await waitFor(() => expect(fake.consult).toHaveBeenCalledTimes(1));
  fireEvent.click(ask);
  await screen.findByText('Answer in child');
  expect(fake.consult.mock.calls[0]).toEqual([
    42231,
    'p',
    'finch',
    { requestId: expect.any(String), homeChatId: 'home', question: 'Which date?' },
  ]);
  expect(fake.consult.mock.calls[1]).toEqual(fake.consult.mock.calls[0]);
  expect(screen.getByText('Needs attention')).toBeVisible();
});
it('shows the fixed folder for an existing path project instead of submitting an unsupported folder edit', async () => {
  render(app());
  fireEvent.click(await screen.findByLabelText('Project settings'));
  fireEvent.mouseDown(screen.getByTestId('project-folders'), { button: 0 });
  expect(await screen.findByText('/studio/northwind')).toBeVisible();
  expect(screen.queryByText('Save folders')).toBeNull();
  expect(fake.folders).not.toHaveBeenCalled();
});

it('keeps Today with the personal assistant when reopening and out of ordinary scratch chats', async () => {
  fake.chat = 'scratch-assistant';
  fake.list.mockResolvedValue({
    ...directory,
    bots: [{ ...bot, coordinator: true, chatId: fake.chat, name: 'Personal assistant' }],
  });
  const { rerender } = render(app());
  expect(await screen.findByTestId('my-work')).toBeVisible();
  expect(screen.getByText('Ordinary chat')).toBeVisible();
  expect(screen.queryByLabelText('Project overview')).toBeNull();
  fake.chat = 'scratch-unrelated';
  rerender(app());
  expect(screen.queryByTestId('my-work')).toBeNull();
  expect(screen.getByText('Ordinary chat')).toBeVisible();
});

it('restores credited answers after reopening Home and attaches only the selected child', async () => {
  const { rerender } = render(app());
  await screen.findByText('Ask Finch');
  fake.chat = 'specialist';
  rerender(app());
  fake.consults.mockResolvedValue([
    { botId: 'iris', name: 'Iris', chatId: 'newer', question: 'What changed?' },
    { botId: 'finch', name: 'Finch', chatId: 'older', question: 'Which date?' },
  ]);
  fake.chat = 'home';
  rerender(app());
  expect(await screen.findByLabelText('Reply from Iris')).toHaveTextContent('Answer in newer');
  expect(fake.consults).toHaveBeenLastCalledWith(42231, 'p', 'home');
  expect([...fake.attached]).toEqual(['newer']);
  fireEvent.keyDown(screen.getByText('2 consults'), { key: 'Enter' });
  fireEvent.click(await screen.findByText('Finch · Which date?'));
  expect(await screen.findByLabelText('Reply from Finch')).toHaveTextContent('Answer in older');
  expect([...fake.attached]).toEqual(['older']);
  expect(screen.queryByText(/Internal prompt/)).toBeNull();
  fireEvent.click(screen.getByTestId('project-consult'));
  expect(fake.open).toHaveBeenCalledWith('older');
  expect(fake.consult).not.toHaveBeenCalled();
});

it('separates personal instructions from team settings and keeps private memory out of both', async () => {
  render(app());
  fireEvent.click(await screen.findByLabelText('Project settings'));
  expect(screen.queryByLabelText('My instructions')).not.toBeInTheDocument();
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Bots' }), { button: 0 });
  expect(await screen.findByLabelText('My instructions')).toHaveValue('Private');
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Private memory' }), { button: 0 });
  fireEvent.change(await screen.findByLabelText('Memory for this project'), { target: { value: 'My own notes' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save memory' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  fireEvent.click(screen.getByLabelText('Project settings'));
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Private memory' }), { button: 0 });
  expect(await screen.findByLabelText('Memory for this project')).toHaveValue('My own notes');
  expect(fake.save).not.toHaveBeenCalled();
});

const proposal = { id: 'h1', botId: 'finch', name: 'Finch', question: 'Check the launch dates', chatId: null } as const;
it('reviews a coordinator handoff inline, approves it once and stops the child from its receipt', async () => {
  fake.handoffs.mockResolvedValue([{ ...proposal, status: 'pending' }]);
  fake.decideHandoff.mockResolvedValue({ ...proposal, status: 'approved', chatId: 'child' });
  fake.running.add('child');
  render(app());
  const card = await screen.findByLabelText('Proposed handoff to Finch');
  expect(card).toHaveTextContent('Atlas proposes asking Finch');
  expect(card).toHaveTextContent('Check the launch dates');
  fireEvent.click(screen.getByTestId('handoff-approve-h1'));
  fireEvent.click(screen.getByTestId('handoff-approve-h1'));
  expect(await screen.findByLabelText('Reply from Finch')).toHaveTextContent('Answer in child');
  expect(fake.decideHandoff.mock.calls).toEqual([[42231, 'p', 'h1', 'approve', 'home']]);
  expect(screen.queryByLabelText('Proposed handoff to Finch')).toBeNull();
  fireEvent.click(screen.getByTestId('consult-stop-child'));
  expect(fake.cancel).toHaveBeenCalledWith('child');
  expect(fake.consult).not.toHaveBeenCalled();
});

it('shows a declined handoff as declined and offers only a retry for an approval that never started', async () => {
  fake.handoffs.mockResolvedValue([{ ...proposal, status: 'pending' }]);
  fake.decideHandoff.mockResolvedValue({ ...proposal, status: 'declined' });
  const { unmount } = render(app());
  fireEvent.click(await screen.findByTestId('handoff-decline-h1'));
  expect(await screen.findByTestId('handoff-declined')).toHaveTextContent(
    'You declined asking Finch: Check the launch dates',
  );
  expect(screen.queryByTestId('handoff-approve-h1')).toBeNull();
  unmount();
  fake.handoffs.mockResolvedValue([{ ...proposal, id: 'h2', status: 'approved' }]);
  render(app());
  expect(await screen.findByTestId('handoff-approve-h2')).toHaveTextContent('Try again');
  expect(screen.queryByTestId('handoff-decline-h2')).toBeNull();
  expect(fake.consult).not.toHaveBeenCalled();
});
