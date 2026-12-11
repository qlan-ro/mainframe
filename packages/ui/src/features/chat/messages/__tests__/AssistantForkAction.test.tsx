import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { AdapterInfo, Chat } from '@qlan-ro/mainframe-types';
import { useAdaptersStore } from '@/store/adapters';
import { NativeSessionNavigation } from '../../thread/native-session-navigation';
import { AssistantForkAction } from '../AssistantForkAction';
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

vi.mock('@assistant-ui/react', () => ({
  useAuiState: (selector: (s: unknown) => unknown) =>
    selector({
      message: { id: state.messageId, status: { type: state.messageStatus } },
      thread: { messages: state.messages, isRunning: state.threadRunning },
      threadListItem: { id: 'chat-1', remoteId: state.remoteId, custom: state.custom },
      threads: { threadItems: [] },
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
  expect(button()).toBeDisabled();
  expect(screen.getByTestId('hint')).toHaveTextContent(reason);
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
