import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import type { AdapterInfo, Chat } from '@qlan-ro/mainframe-types';
import { useAdaptersStore } from '@/store/adapters';
import { NativeSessionNavigation } from '../../thread/native-session-navigation';
import { AssistantForkAction } from '../AssistantForkAction';
import { CoordinatorForkMarkers, CoordinatorForks } from '../CoordinatorForks';
import { useCoordinatorForkIndex } from '../coordinator-fork-index';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { MessageActionBar } from '../MessageActionBar';
import { NativeMessageActions } from '../native-message-actions';

const initial = {
  messageId: 'reply-1',
  messageStatus: 'complete',
  threadRunning: false,
  remoteId: 'chat-1' as string | null,
  custom: {} as Record<string, unknown>,
  messages: [] as Record<string, unknown>[],
  nested: false,
  noProvider: false,
  embedded: undefined as Chat | undefined,
};
const state = vi.hoisted(() => ({ fork: vi.fn() })) as typeof initial & { fork: ReturnType<typeof vi.fn> };

const coordinator = vi.hoisted(() => ({
  fork: vi.fn(),
  rename: vi.fn(),
  open: vi.fn(),
  reload: vi.fn(),
  workerId: 'worker',
  items: [] as { id: string; remoteId: string; title?: string; custom?: { parentChatId: string } }[],
}));

vi.mock('@/features/projects/bot-directory', () => ({
  useDirectBot: (id?: string) => (id === 'chat-1' ? { coordinator: true } : undefined),
}));
vi.mock('@/lib/daemon/active-daemon', async (original) => {
  const actual = await original<typeof import('@/lib/daemon/active-daemon')>();
  return { ...actual, getActiveDaemon: () => ({ ...actual.getActiveDaemon(), id: coordinator.workerId }) };
});
vi.mock('@/lib/api/chats', () => ({ forkChat: coordinator.fork }));
vi.mock('@/lib/daemon/acp-sessions', () => ({ renameAcpSession: coordinator.rename }));
vi.mock('@/lib/session-nav', () => ({ openSessionById: coordinator.open }));
vi.mock('@assistant-ui/react', () => ({
  useAui: () => ({
    threads: {
      getState: () => ({ mainThreadId: 'chat-1', threadItems: coordinator.items }),
      reload: coordinator.reload,
    },
  }),
  useAuiState: (selector: (s: unknown) => unknown) =>
    selector({
      message: {
        id: state.messageId,
        status: { type: state.messageStatus },
        content: [{ type: 'text', text: 'Reply' }],
      },
      thread: { messages: state.messages, isRunning: state.threadRunning },
      threadListItem: { id: 'chat-1', remoteId: state.remoteId, custom: state.custom },
      threads: { threadItems: coordinator.items },
    }),
  ActionBarPrimitive: { Root: ({ children }: { children: ReactNode }) => <div>{children}</div> },
}));
vi.mock('@/components/ui/tooltip', () => ({
  Tooltip: ({ children }: { children: ReactNode }) => <>{children}</>,
  TooltipTrigger: ({ children }: { children: ReactNode }) => <>{children}</>,
  TooltipContent: ({ children }: { children: ReactNode }) => <span data-testid="hint">{children}</span>,
}));
vi.mock('@/features/sessions/use-fork-chat', () => ({
  useForkChat: () => {
    if (state.noProvider) throw new Error('Missing daemon provider');
    return state.fork;
  },
}));
vi.mock('../nested-transcript-context', () => ({ useIsNestedTranscript: () => state.nested }));
vi.mock('../../runtime/chat-extras', () => ({
  useChatExtras: () => undefined,
  useChatExtrasSelector: (select: (extras: unknown) => unknown) => select({ state: { chatConfig: state.embedded } }),
}));
vi.mock('../use-reply-text', () => ({ useReplyText: () => () => 'Reply' }));
vi.mock('../TurnBookmarkAction', () => ({ useTurnBookmarkAction: () => null }));

const button = () => screen.queryByTestId('chat-assistant-message-fork');

beforeEach(() => {
  Object.assign(state, initial, {
    custom: { adapterId: 'claude', vendorSessionId: 'sess-1', isRunning: false, hasPending: false },
    messages: [
      { id: 'msg-1', role: 'user' },
      { id: 'reply-1', role: 'assistant' },
      { id: 'msg-2', role: 'user' },
      { id: 'reply-2', role: 'assistant' },
    ],
  });
  state.fork.mockReset();
  coordinator.fork.mockReset().mockResolvedValue({ id: 'new-fork', adapterId: 'claude' });
  coordinator.rename.mockReset().mockResolvedValue({});
  coordinator.open.mockReset();
  coordinator.reload.mockReset();
  coordinator.workerId = 'worker';
  coordinator.items = [{ id: 'chat-1', remoteId: 'chat-1' }];
  useCoordinatorForkIndex.setState({ workers: {} });
  const adapter = { id: 'claude', name: 'Claude', models: [], capabilities: { planMode: true, fork: true } };
  useAdaptersStore.setState({ byId: { claude: adapter as unknown as AdapterInfo } });
});

it.each<[string, () => void, unknown]>([
  ['an earlier turn before the prompt after it', () => {}, { fromMessageId: 'msg-2' }],
  ['an earlier turn while a later one runs', () => (state.custom.isRunning = true), { fromMessageId: 'msg-2' }],
  ['the latest turn at the current end', () => (state.messageId = 'reply-2'), undefined],
])('forks %s', (_what, arrange, from) => {
  arrange();
  render(<AssistantForkAction />);
  expect(button()).toBeEnabled();
  fireEvent.click(button()!);
  expect(state.fork).toHaveBeenCalledExactlyOnceWith('chat-1', from);
});

const latest = (more: object) => () => Object.assign(state, { messageId: 'reply-2', ...more });
it.each<[string, () => void]>([
  ['for a running message', latest({ messageStatus: 'running' })],
  ['for an interrupted turn', () => (state.messageStatus = 'incomplete')],
  ['on the latest turn while its chat runs', latest({ custom: { adapterId: 'claude', isRunning: true } })],
  ['on a finished message of a turn that still runs', latest({ threadRunning: true })],
  ['between two messages of a turn', () => state.messages.splice(2, 0, { id: 'reply-extra', role: 'assistant' })],
  ['in a nested transcript', () => (state.nested = true)],
  ['in a temporary chat', () => (state.custom.temporary = true)],
  ['in a chat without a project', () => (state.custom.noProject = true)],
  // Nor does it need the daemon's provider there.
  ['in a draft', () => Object.assign(state, { remoteId: null, noProvider: true })],
])('is not offered %s', (_what, arrange) => {
  arrange();
  render(<AssistantForkAction />);
  expect(button()).toBeNull();
});

it.each<[string, () => void, string]>([
  [
    'a cut before the first message of a new provider’s segment',
    () =>
      state.messages.splice(2, 0, {
        id: 'divider',
        role: 'system',
        metadata: { custom: { mainframe: { providerSwitch: { kind: 'provider_switch', toAdapterName: 'Codex' } } } },
      }),
    "Can't fork from before the switch to Codex",
  ],
  [
    'a cut before a prompt still queued',
    () => (state.messages[2]!.metadata = { custom: { mainframe: { queued: true } } }),
    "This message hasn't been sent yet",
  ],
])('refuses %s, and says why', (_what, arrange, reason) => {
  arrange();
  render(<AssistantForkAction />);
  expect(button()).toHaveAttribute('aria-disabled', 'true');
  expect(button()).toHaveAccessibleDescription(reason);
});

it('forks from the native message bar by the embedded chat', () => {
  Object.assign(state, { remoteId: null, custom: {} });
  state.embedded = { id: 'embedded-chat', adapterId: 'claude', claudeSessionId: 'vendor-session' } as Chat;
  render(
    <NativeSessionNavigation.Provider value={vi.fn()}>
      <NativeMessageActions.Provider value={vi.fn()}>
        <MessageActionBar />
      </NativeMessageActions.Provider>
    </NativeSessionNavigation.Provider>,
  );
  expect(screen.getByRole('button', { name: 'Message actions' })).toBeVisible();
  expect(button()).toBeEnabled();
  fireEvent.click(button()!);
  expect(state.fork).toHaveBeenCalledWith('embedded-chat', { fromMessageId: 'msg-2' });
});

function home(chatId = 'chat-1') {
  return (
    <DaemonPortProvider key={coordinator.workerId} port={3000}>
      <CoordinatorForks chatId={chatId}>
        <AssistantForkAction />
        <CoordinatorForkMarkers />
      </CoordinatorForks>
    </DaemonPortProvider>
  );
}

it('cancels the naming dialog without creating a fork', async () => {
  const user = userEvent.setup();
  render(home());
  await user.click(button()!);
  expect(screen.getByRole('dialog')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Create fork' })).toHaveAccessibleDescription('Type a name first');
  await user.type(screen.getByLabelText('Session name'), 'Launch copy');
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(button()).toHaveFocus();
  expect(coordinator.fork).not.toHaveBeenCalled();
  expect(state.fork).not.toHaveBeenCalled();
  expect(coordinator.open).not.toHaveBeenCalled();
});

it('links the named branch to the originating reply across navigation and reload', async () => {
  const user = userEvent.setup();
  const view = render(home());
  await user.click(button()!);
  await user.type(screen.getByLabelText('Session name'), ' Launch copy ');
  await user.keyboard('{Enter}');
  await waitFor(() => expect(coordinator.open).toHaveBeenCalledWith('new-fork'));
  expect(coordinator.fork).toHaveBeenCalledExactlyOnceWith(3000, 'chat-1', { fromMessageId: 'msg-2' });
  expect(coordinator.rename).toHaveBeenCalledExactlyOnceWith(3000, 'new-fork', 'Launch copy', 'claude');

  coordinator.items = [
    ...coordinator.items,
    {
      id: 'new-fork',
      remoteId: 'new-fork',
      title: 'Launch copy',
      custom: { parentChatId: 'chat-1' },
    },
  ];
  view.rerender(home('new-fork'));
  expect(screen.queryByRole('link')).toBeNull();
  view.unmount();
  const saved = localStorage.getItem('mf-coordinator-forks')!;
  useCoordinatorForkIndex.setState({ workers: {} });
  localStorage.setItem('mf-coordinator-forks', saved);
  await useCoordinatorForkIndex.persist.rehydrate();
  const returned = render(home());

  state.messageId = 'reply-2';
  returned.rerender(home());
  expect(screen.queryByRole('link')).toBeNull();
  state.messageId = 'reply-1';
  returned.rerender(home());
  screen.getByRole('link', { name: 'Forked into Launch copy' }).focus();
  await user.keyboard('{Enter}');
  expect(coordinator.open).toHaveBeenCalledTimes(2);
  expect(coordinator.open).toHaveBeenLastCalledWith('new-fork');

  coordinator.workerId = 'other-worker';
  returned.rerender(home());
  expect(screen.queryByRole('link')).toBeNull();
  coordinator.workerId = 'worker';
  returned.rerender(home());
  expect(screen.getByRole('link', { name: 'Forked into Launch copy' })).toBeVisible();
  coordinator.items = coordinator.items.filter((item) => item.remoteId !== 'new-fork');
  returned.rerender(home());
  expect(screen.queryByRole('link')).toBeNull();
});

it('retries naming an existing fork after the title write fails', async () => {
  const user = userEvent.setup();
  coordinator.rename.mockRejectedValueOnce(new Error('Connection lost'));
  render(home());
  await user.click(button()!);
  await user.type(screen.getByLabelText('Session name'), 'Launch copy');
  await user.click(screen.getByRole('button', { name: 'Create fork' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Connection lost');
  expect(coordinator.open).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Try again' }));
  await waitFor(() => expect(coordinator.open).toHaveBeenCalledWith('new-fork'));
  expect(coordinator.fork).toHaveBeenCalledTimes(1);
  expect(coordinator.rename).toHaveBeenCalledTimes(2);
});
