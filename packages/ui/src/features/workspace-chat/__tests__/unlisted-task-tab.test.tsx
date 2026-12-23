/** The tab of a delegated task, which the session list leaves out: its whole chat, down to its answer. */
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ConnectionStatusProvider } from '@/app/ConnectionStatusContext';
import { TooltipProvider } from '@/components/ui/tooltip';
import { TurnFixture, assistant, bash, text, user } from '@/features/chat/messages/turn/__tests__/fixtures';
import { createChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import type { RunTab } from '@/store/run-pane';

const messages = vi.hoisted(() => ({ held: [] as unknown[] }));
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
vi.mock('../OwnFiles', () => ({ OwnFiles: ({ children }: { children: ReactNode }) => children }));

import { ChatTabBody } from '../ChatTabBody';

const tab = { id: 'chat-kid', kind: 'chat', role: 'task', title: 'Race review' } as unknown as RunTab;

it.each([
  ['at once', [text('No races found.')]],
  ['after some work', [bash('b1', 'git diff'), text('No races found.')]],
])('shows what a task answered %s', (_when, content) => {
  const stamps = content.map(
    ({ type }) => ({ id: 't1', part: 0, round: 0, role: type === 'text' ? 'answer' : 'work' }) as const,
  );
  messages.held = [user('Look for races', 'u1'), assistant(content, 'a1', { stamps })];
  render(
    <ConnectionStatusProvider value={{ state: 'connected', daemonStatus: 'running' }}>
      <TooltipProvider>
        <TurnFixture rootId="task-tab" messages={[]}>
          <ChatTabBody tab={tab} chatId="kid" active />
        </TurnFixture>
      </TooltipProvider>
    </ConnectionStatusProvider>,
  );
  expect(screen.getByTestId('workspace-chat-header-kid')).toHaveTextContent('Race reviewDelegated task');
  expect(screen.getByText('No races found.')).toBeVisible();
});
