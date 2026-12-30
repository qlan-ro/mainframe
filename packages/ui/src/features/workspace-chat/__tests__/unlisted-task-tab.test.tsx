/** The tab of a delegated task, which the session list leaves out: its whole chat, down to its answer. */
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ConnectionStatusProvider } from '@/app/ConnectionStatusContext';
import { TooltipProvider } from '@/components/ui/tooltip';
import { TurnFixture, assistant, bash, text, user } from '@/features/chat/messages/turn/__tests__/fixtures';
import { createChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import type { RunTab } from '@/store/run-pane';
import type { Chat, TaskStatus } from '@qlan-ro/mainframe-types';

const messages = vi.hoisted(() => ({ held: [] as unknown[] }));
const chat = vi.hoisted(() => ({ state: null as unknown }));
vi.mock('@/features/chat/orchestration/use-task-chat', () => ({
  useTaskChat: () => ({
    messages: messages.held,
    hiddenCount: 0,
    loadState: { type: 'ready' },
    pendingToolIds: new Set(),
    state: createChatThreadState('kid'),
    world: {},
  }),
}));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({
  useDaemonPort: () => 31415,
  useKnownDaemonPort: () => 31415,
}));
vi.mock('@/features/sessions/runtime/use-chat-controller', () => ({
  useChatController: () => ({ getState: () => chat.state, subscribeState: () => () => undefined }),
}));
vi.mock('../OwnFiles', () => ({ OwnFiles: ({ children }: { children: ReactNode }) => children }));

import { ChatTabBody } from '../ChatTabBody';

const tab = { id: 'chat-kid', kind: 'chat', role: 'task', title: 'Race review' } as unknown as RunTab;

function show(status?: TaskStatus, parent: Parameters<typeof TurnFixture>[0]['messages'] = []) {
  const delegation = status && { taskId: 'task-1', role: 'review', status };
  chat.state = { ...createChatThreadState('kid'), chatConfig: { id: 'kid', delegation } as Chat };
  render(
    <ConnectionStatusProvider value={{ state: 'connected', daemonStatus: 'running' }}>
      <TooltipProvider>
        <TurnFixture rootId="task-tab" messages={parent}>
          <ChatTabBody tab={tab} chatId="kid" active />
        </TurnFixture>
      </TooltipProvider>
    </ConnectionStatusProvider>,
  );
}
const status = () => screen.queryByTestId('workspace-chat-status-kid')?.textContent;

it.each<[TaskStatus | undefined, string | undefined]>([
  ['failed', 'failed'],
  ['waiting', 'waiting on you'],
  ['cancelled', 'stopped'],
  ['interrupted', 'interrupted'],
  [undefined, undefined],
])('says how a task that is %s stands, in its row’s words', (recorded, words) => {
  messages.held = [];
  show(recorded);
  expect(status()).toBe(words);
});

it('takes the result its parent got over an older record', () => {
  messages.held = [];
  show('running', [
    user('<mainframe-task-result task="task-1" chat="kid" status="failed">\nIt broke.\n</mainframe-task-result>', 'r1'),
  ]);
  expect(status()).toBe('failed');
});

it.each([
  ['at once', [text('No races found.')]],
  ['after some work', [bash('b1', 'git diff'), text('No races found.')]],
])('shows what a task answered %s', (_when, content) => {
  const stamps = content.map(
    ({ type }) => ({ id: 't1', part: 0, round: 0, role: type === 'text' ? 'answer' : 'work' }) as const,
  );
  messages.held = [user('Look for races', 'u1'), assistant(content, 'a1', { stamps })];
  show('completed');
  expect(screen.getByTestId('workspace-chat-footer-kid')).toHaveTextContent('Delegated task·read-onlydone');
  expect(screen.getByText('No races found.')).toBeVisible();
  expect(screen.getByTestId('chat-user-bubble')).toHaveTextContent('Look for races');
  expect(screen.queryByText('Result')).toBeNull();
});

it.each(['Look for races', 'Reading the diff.', 'No races found.'])(
  'offers Quote for selected words: "%s"',
  async (words) => {
    const stamp = (role: 'work' | 'answer') => ({ id: 't1', part: 0, round: 0, role }) as const;
    messages.held = [
      user('Look for races', 'u1'),
      assistant([text('Reading the diff.'), text('No races found.')], 'a1', {
        stamps: [stamp('work'), stamp('answer')],
      }),
    ];
    show('running');
    const element = screen.getByText(words);
    window.getSelection()!.selectAllChildren(element);
    fireEvent.mouseUp(element);
    expect(await screen.findByRole('button', { name: 'Quote' })).toBeVisible();
  },
);
