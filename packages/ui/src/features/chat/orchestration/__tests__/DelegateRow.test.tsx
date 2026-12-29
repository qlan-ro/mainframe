import {
  ARGS,
  card,
  delivered,
  f,
  list,
  listed,
  openButton,
  returned,
  row,
  toggle,
  workspaceTabs,
} from './delegate-row-fixture';
import { expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ToolPart } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { TooltipProvider } from '@/components/ui/tooltip';
import { ChatTabBody } from '@/features/workspace-chat/ChatTabBody';
import { NativeSessionNavigation } from '../../thread/native-session-navigation';
import { switchToThread } from './fixtures';

it.each([
  ['a listed task', 'regular'],
  ['an archived one, without restoring it,', 'archived'],
] as const)('opens %s beside the parent, which stays the conversation', async (_what, status) => {
  list(listed('running'), status);
  render(row());
  expect(card()).toHaveTextContent('Delegated');
  expect(card()).toHaveTextContent('Race review');
  expect(card()).toHaveAttribute('data-activity-id', 'tu-1');
  expect(openButton()).toHaveAccessibleName('Open Race review in the workspace');
  expect(openButton()).toHaveAttribute('data-transcript-desktop-action');
  await userEvent.click(openButton());
  expect(workspaceTabs()).toEqual([
    { id: 'chat-kid', kind: 'chat', title: 'Race review', chatId: 'kid', role: 'task' },
  ]);
  expect(switchToThread).not.toHaveBeenCalled();
  expect(f.unarchive).not.toHaveBeenCalled();
});

it('opens a task the list does not hold by its id, on its whole transcript', async () => {
  list();
  render(row());
  expect(card()).toHaveTextContent('Task: Review');
  await userEvent.click(openButton());
  const [tab] = workspaceTabs();
  expect(tab).toEqual({ id: 'chat-kid', kind: 'chat', title: 'Task: Review', chatId: 'kid', role: 'task' });
  render(
    <TooltipProvider>
      <ChatTabBody tab={tab!} chatId="kid" active />
    </TooltipProvider>,
  );
  expect(await screen.findByTestId('chat-tool-delegate-task-transcript-kid')).toHaveTextContent(
    'Child transcript loaded.',
  );
  expect(switchToThread).not.toHaveBeenCalled();
});

it('opens an archived task natively without restoring it', async () => {
  list(listed('running'), 'archived');
  const open = vi.fn();
  render(<NativeSessionNavigation.Provider value={open}>{row()}</NativeSessionNavigation.Provider>);
  await userEvent.click(screen.getByRole('button', { name: 'Open Race review, running' }));
  expect(open).toHaveBeenCalledWith('kid', 'task');
  expect(f.unarchive).not.toHaveBeenCalled();
  expect(workspaceTabs()).toEqual([]);
});

it.each([
  ['its chat’s steps', { result: returned() }, undefined, 'kid|task_kid|going|'],
  [
    'with the result the parent received',
    { result: returned() },
    delivered('completed', 'No races found.'),
    'kid|task_kid|done|No races found.',
  ],
  [
    'with what a call that waited returned',
    { result: returned({ status: 'failed', error: 'Out of budget', summary: 'Half done' }) },
    undefined,
    'kid|task_kid|failed|Out of budget Half done',
  ],
  ['the task until the call returns', {}, undefined, `unknown|${ARGS.task}|`],
  [
    'why the call was refused',
    { result: 'Too many delegated tasks for this chat.', isError: true },
    undefined,
    `failed|${ARGS.task}|Too many delegated tasks for this chat.`,
  ],
])('shows %s once opened', async (_what, props, marker, body) => {
  f.delivered = marker;
  list();
  render(row(props));
  expect(screen.queryByTestId('steps')).toBeNull();
  await userEvent.click(toggle());
  expect((await screen.findByTestId('steps')).textContent!.replace(/\s+/g, ' ')).toBe(body);
});

it('opens itself each time it starts waiting on you, also after you closed it', async () => {
  const status = () => screen.getByTestId('chat-tool-delegate-task-card-receipt').querySelector('[data-status]');
  list(listed('running', { delegatedWaiting: true }));
  const { rerender } = render(row());
  expect(await screen.findByTestId('steps')).toBeVisible();
  expect(status()).toHaveAttribute('data-status', 'needs-you');
  await userEvent.click(toggle());
  expect(card()).toHaveAttribute('data-state', 'closed');
  list(listed('running'));
  act(() => rerender(row()));
  expect(card()).toHaveAttribute('data-state', 'closed');
  list(listed('running', { hasPending: true }));
  act(() => rerender(row()));
  expect(card()).toHaveAttribute('data-state', 'open');
  expect(status()).toHaveAttribute('data-status', 'needs-you');
});

const GOAL = {
  toolName: 'mcp__mainframe__computer_run',
  args: { app: '/Applications/Notes.app', goal: 'Read the title', mode: 'seeOnly' },
};
it('shows a goal in a Mac app as the task it is, with its chat to open', () => {
  list(listed('completed'));
  render(row({ ...GOAL, result: returned({ status: 'completed', summary: 'It is Draft.' }) }));
  expect(card()).toHaveTextContent('Delegated');
  expect(openButton()).toBeInTheDocument();
});

it.each<[string, Partial<ToolPart>, string]>([
  ['not answered', { result: '{"state":"waitingForApproval","app":{"name":"Notes"}}' }, 'not answered yet'],
  ['refused', { result: 'The person said no. Stop.', isError: true }, 'you said no'],
])('shows a goal whose app is %s as the question it was', (_name, over, receipt) => {
  list();
  render(row({ ...GOAL, ...over }));
  expect(card()).toHaveTextContent('Asked to see');
  expect(card()).toHaveTextContent('Notes');
  expect(card()).toHaveTextContent(receipt);
  expect(card()).not.toHaveTextContent('Delegated');
});
