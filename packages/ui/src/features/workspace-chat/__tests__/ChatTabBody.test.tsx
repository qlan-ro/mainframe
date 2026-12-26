import { ConversationMenuSlot } from '../ConversationMenu';
/**
 * ChatTabBody — a listed chat in a workspace tab: what its menu offers for a
 * fork, a session and a delegated task, and what stands in while it has no chat
 * to show. The thread binding is stubbed; DraftKeeper.test runs the real one.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { SessionCustom } from '@/features/sessions/view-model/chat-to-thread-custom';
import type { ChatTabRole, RunTab } from '@/store/run-pane';
import { onSurfaceIntent } from '@/store/surface-intents';

interface Item {
  id: string;
  remoteId?: string;
  title?: string;
  status: string;
  custom: Partial<SessionCustom>;
}
let items: Item[] = [];
let mainThreadId = 'main';
const switchToThread = vi.fn();
const reload = vi.fn();
const rename = vi.fn();
const archive = vi.fn(async () => undefined);
vi.mock('@assistant-ui/react', () => ({
  AuiProvider: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
  useAui: () => ({
    threads: { switchToThread, reload, getState: () => ({ mainThreadId }) },
    threadListItem: { rename, archive },
  }),
  useAuiState: (select: (s: unknown) => unknown) =>
    select({ threads: { threadItems: items, mainThreadId }, threadListItem: items[0] }),
}));
const cancelDelegatedTask = vi.fn(async (..._args: string[]) => undefined);
vi.mock('@/lib/api/background-tasks', () => ({
  cancelDelegatedTask: (...args: string[]) => cancelDelegatedTask(...args),
}));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({
  useDaemonPort: () => 31415,
  useKnownDaemonPort: () => 31415,
}));
vi.mock('@/features/sessions/runtime/chat-controller-registry', () => ({
  chatControllerRegistry: { getOrCreate: () => ({ load: () => Promise.reject(new Error('gone')) }) },
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('@/lib/toast', () => ({ mfToast: toast }));
vi.mock('@/features/sessions/use-projects', () => ({
  useProjects: () => ({ projects: [{ id: 'p1', path: '/proj' }] }),
}));
vi.mock('../use-conversation-thread', () => ({ useConversationThread: () => ({}) }));
vi.mock('../DraftKeeper', () => ({
  DraftKeeper: ({ chatId }: { chatId: string }) => <div data-testid={`keeper-${chatId}`} />,
}));
vi.mock('@/features/chat/thread/ChatThread', async () => {
  const { useOpenFile } = await import('@/features/chat/tools/chat-tool-context');
  return {
    ChatThread: () => {
      const { openFile } = useOpenFile();
      return (
        <>
          <button type="button" data-testid="thread" onClick={() => openFile('src/a.ts')} />
          <textarea aria-label="Beside" data-mf-composer-input="" />
        </>
      );
    },
  };
});
vi.mock('@/features/projects/consults/ConsultScope', () => ({
  ConsultScope: ({ conversation, children }: { conversation: string; children: React.ReactNode }) => (
    <div data-testid={`consults-${conversation}`}>{children}</div>
  ),
}));
vi.mock('@/features/side-chat/SideChatToggle', () => ({ SideChatToggle: () => <div data-testid="side-toggle" /> }));
vi.mock('@/features/side-chat/use-side-chat-tab', () => ({ useSideChatTab: () => undefined }));

import { ConnectionStatusProvider, type ConnectionStatus } from '@/app/ConnectionStatusContext';
import { resetStops } from '@/features/session-panel/use-stop';
import { useSessionListLoadState } from '@/features/sessions/runtime/list-load-state';
import { ChatTabBody } from '../ChatTabBody';
import { useMountedConversations } from '../mounted-conversations';

const tab = (role: ChatTabRole): RunTab => ({
  id: 'chat-kid',
  kind: 'chat',
  title: 'Saved title',
  chatId: 'kid',
  role,
});
function list(custom: Partial<SessionCustom> = {}, id = 'kid') {
  items = [{ id, remoteId: 'kid', title: 'Race review', status: 'regular', custom: { adapterId: 'codex', ...custom } }];
}
const body = ({
  role = 'fork' as ChatTabRole,
  active = true,
  state = 'connected' as ConnectionStatus['state'],
} = {}) => (
  <ConnectionStatusProvider value={{ state, daemonStatus: 'running' }}>
    <TooltipProvider>
      <ConversationMenuSlot tabId="chat-kid" />
      <ChatTabBody tab={tab(role)} chatId="kid" active={active} />
    </TooltipProvider>
  </ConnectionStatusProvider>
);
const listLoad = (state: { loaded?: boolean; failed?: boolean }) => act(() => useSessionListLoadState.setState(state));
const pass = (ms: number) => act(() => vi.advanceTimersByTime(ms));
const openMenu = () => fireEvent.click(screen.getByTestId('workspace-actions-chat-kid'));
const rows = () => String(screen.getAllByRole('menuitem').map((row) => row.textContent));
const says = (text: string) => expect(screen.getByRole('status')).toHaveTextContent(text);

beforeEach(() => {
  vi.useFakeTimers();
  items = [];
  mainThreadId = 'main';
  listLoad({ loaded: true, failed: false });
  vi.clearAllMocks();
  resetStops();
});
afterEach(() => vi.useRealTimers());

it('is the whole chat of a fork: its actions, its own draft and files, and a way to the column', async () => {
  const paths: string[] = [];
  const stop = onSurfaceIntent((intent) => intent.type === 'open-file' && paths.push(intent.path));
  list({ parentChatId: 'main', projectId: 'p1', worktreePath: '/wt/kid' }, '__LOCALID_1');
  const view = render(body());
  expect(screen.queryByText('Race review')).toBeNull();
  expect(screen.getByTestId('keeper-__LOCALID_1')).toBeInTheDocument();

  expect(screen.getByTestId('consults-kid')).toContainElement(screen.getByTestId('thread'));
  fireEvent.click(screen.getByTestId('thread'));
  stop();
  expect(paths).toEqual(['/wt/kid/src/a.ts']);
  openMenu();
  expect(screen.getByTestId('side-toggle')).toBeInTheDocument();
  fireEvent.click(screen.getByTestId('workspace-chat-promote-kid'));
  expect(switchToThread).toHaveBeenCalledWith('__LOCALID_1');
  openMenu();
  await act(async () => fireEvent.click(screen.getByTestId('workspace-chat-export')));
  expect(toast.error).toHaveBeenCalledExactlyOnceWith('Could not export the transcript', { description: 'gone' });
  expect(screen.getByTestId('workspace-chat-export')).toBeEnabled();

  // It has the composer while it is open, and is viewed while in front, under both ids.
  const declared = () => {
    const { composing, viewed, held } = useMountedConversations.getState();
    return [composing, held, viewed].map((ids) => [...ids].sort());
  };
  const both = ['__LOCALID_1', 'kid'];
  expect(declared()).toEqual([both, both, both]);
  view.rerender(body({ active: false }));
  expect(declared()).toEqual([both, both, []]);
  view.unmount();
  expect(declared()).toEqual([[], [], []]);
});

it('has the menu the chat has in the main column, and acts on its own chat', async () => {
  list({ parentChatId: 'main', projectId: 'p1', tags: [] });
  render(body());
  openMenu();
  expect(rows()).toMatch(/^Pin,Rename,Tags,Fork.*,Open in the chat column,Search,Export chat as Markdown,Archive$/);
  await act(async () => fireEvent.click(screen.getByText('Archive')));
  expect(archive).toHaveBeenCalledOnce();

  openMenu();
  fireEvent.click(screen.getByText('Rename'));
  pass(200);
  const field = screen.getByTestId('sessions-rename-input');
  expect(field).toHaveFocus();
  fireEvent.change(field, { target: { value: 'Lock the queue' } });
  fireEvent.keyDown(field, { key: 'Enter' });
  expect(rename).toHaveBeenCalledExactlyOnceWith('Lock the queue');
  expect(screen.getByTestId('workspace-actions-chat-kid')).toBeInTheDocument();
});

it('offers an archived chat only what still works for it', () => {
  list();
  items[0]!.status = 'archived';
  render(body());
  fireEvent.keyDown(screen.getByTestId('workspace-actions-chat-kid'), { key: 'Enter' });
  expect(rows()).toBe('Open in the chat column,Export chat as Markdown');
});

it.each([
  ['queued', {}, 'queued', true],
  ['running', {}, 'running', true],
  ['waiting', {}, 'needs-you', true],
  ['running', { hasPending: true }, 'needs-you', true],
  ['running', { delegatedWaiting: true }, 'needs-you', true],
  ['completed', {}, 'completed', false],
  ['failed', {}, 'failed', false],
  ['interrupted', {}, 'stopped', false],
  ['completed', { hasPending: true }, 'needs-you', false],
  // Its chat goes on by itself; the task that ended can't be stopped.
  ['completed', { isRunning: true }, 'running', false],
  ['interrupted', { isRunning: true }, 'running', false],
  ['failed', { isRunning: true }, 'failed', false],
])(
  'a delegated task that is %s %j reads as %s, and stops on its parent’s behalf (T1c)',
  (status, over, shown, stoppable) => {
    const delegation = { taskId: 'task-1', role: 'review', status } as SessionCustom['delegation'];
    list({ parentChatId: 'main', delegation, ...over });
    render(body({ role: 'task' }));
    expect(screen.getByTestId('workspace-chat-footer-kid')).toHaveTextContent('Delegated task · codex');
    expect(screen.getByTestId('workspace-chat-status-kid').dataset.status).toBe(shown);
    openMenu();
    expect(screen.queryByTestId('side-toggle')).toBeNull();
    const stop = screen.queryByTestId('workspace-chat-stop-kid');
    if (stop) fireEvent.click(stop);
    expect(cancelDelegatedTask.mock.calls).toEqual(stoppable ? [['main', 'task-1']] : []);
  },
);

it('calls a chat gone once it had its time to reach a list that has loaded, whatever comes of a reload', () => {
  listLoad({ loaded: false });
  const view = render(body());
  pass(60_000);
  says('Opening the chat…');
  listLoad({ loaded: true });
  pass(4_000);
  listLoad({ loaded: true, failed: false });
  view.rerender(body());
  pass(999);
  says('Opening the chat…');
  pass(1);
  says('This chat is no longer here.');
  listLoad({ failed: true });
  says('This chat is no longer here.');
});

it.each([
  ['the first request', false],
  ['a reload', true],
])('offers to ask again when %s for the list fails, and then gives the chat its time', (_, loaded) => {
  listLoad({ loaded, failed: true });
  render(body());
  pass(60_000);
  says('The session list could not be loaded.');
  fireEvent.click(screen.getByTestId('workspace-chat-retry-kid'));
  expect(reload).toHaveBeenCalledOnce();
  listLoad({ loaded: true, failed: false });
  expect(screen.queryByTestId('workspace-chat-retry-kid')).toBeNull();
  says('Opening the chat…');
  pass(5_000);
  says('This chat is no longer here.');
});

it.each(['disconnected', 'connecting'] as const)(
  'waits while the app is %s, and gives the chat its time after it',
  (state) => {
    const view = render(body({ state }));
    pass(60_000);
    says('Waiting for the connection…');
    view.rerender(body());
    says('Opening the chat…');
    pass(60_000);
    says('This chat is no longer here.');
    view.rerender(body({ state }));
    says('Waiting for the connection…');
    // The list is asked again: what it said before is not its answer.
    view.rerender(body());
    says('Opening the chat…');
  },
);

it('shows the chat as soon as it is listed, and steps aside once it is the conversation', () => {
  const view = render(body());
  list();
  view.rerender(body());
  expect(screen.getByTestId('thread')).toBeInTheDocument();
  mainThreadId = 'kid';
  view.rerender(body());
  expect(screen.queryByTestId('thread')).toBeNull();
  expect(useMountedConversations.getState().composing.has('kid')).toBe(false);
});

it.each<[string, from: () => HTMLElement, becomes: string, to: () => HTMLElement]>([
  [
    'moves to the main column with its chat',
    () => screen.getByLabelText('Beside'),
    'kid',
    () => screen.getByLabelText('Main'),
  ],
  ['stays where it was when it was elsewhere', () => screen.getByText('Else'), 'kid', () => screen.getByText('Else')],
  ['goes nowhere when the tab closes', () => screen.getByLabelText('Beside'), 'main', () => document.body],
])('the caret of a chat’s message box %s', (_name, from, becomes, to) => {
  list();
  const page = (tabOpen: boolean) => (
    <>
      <textarea aria-label="Main" data-mf-composer-input="" />
      <button type="button">Else</button>
      {tabOpen && <div data-conversation-tab="active">{body()}</div>}
    </>
  );
  const view = render(page(true));
  from().focus();
  mainThreadId = becomes;
  view.rerender(page(becomes === 'kid'));
  pass(0);
  expect(to()).toHaveFocus();
});
