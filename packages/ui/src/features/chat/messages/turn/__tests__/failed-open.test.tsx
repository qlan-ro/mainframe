import { buildChatExtras } from '../../../runtime/chat-extras';
import { createChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import type { AcpChatController } from '../../../controller/acp-chat-controller';
import { listBackgroundTasks } from '@/lib/api/background-tasks';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useUiPrefs } from '@/store/ui-prefs';
import { TurnFixture, assistant, bash, failed, stamp, tool, user, prompt } from './fixtures';

vi.mock('../../AssistantForkAction', () => ({ AssistantForkAction: () => null }));
vi.mock('@/lib/api/background-tasks', () => ({
  listBackgroundTasks: vi.fn(),
  readBackgroundTaskOutput: vi.fn().mockResolvedValue({ text: 'output so far', truncated: false }),
}));

// The task's own chat has no daemon here; its row and its Result are the real ones.
vi.mock('../../../orchestration/TaskChatSteps', () => ({ TaskChatSteps: () => <div data-testid="task-steps" /> }));

function extrasWith(backgroundTasks: Record<string, object>) {
  const state = createChatThreadState('chat-fixture');
  return buildChatExtras({} as AcpChatController, 31415, { ...state, backgroundTasks } as typeof state);
}
const background = { bg: { id: 'bg', kind: 'agent', description: 'x', startedAt: 1 } };
const header = () => screen.getByTestId(/^chat-work-toggle-/);

const row = (id: string) => screen.getByTestId(`chat-row-${id}-toggle`);

beforeEach(() => useUiPrefs.setState({ finishedWork: 'open' }));

it('keeps six different failures closed after later successes and still counts all six', () => {
  const failures = Array.from({ length: 6 }, (_, i) => bash(`bad-${i}`, `check ${i}`, failed));
  render(
    <TurnFixture
      rootId="moved-on"
      messages={[
        user('Hi'),
        assistant([...failures, bash('one', 'ls'), bash('two', 'pwd')], 'message', {
          stamps: [
            ...failures.map(() => stamp('hi', 'work', { outcome: 'failed' })),
            stamp('hi', 'work'),
            stamp('hi', 'work'),
          ],
        }),
      ]}
    />,
  );
  expect(header()).toHaveAccessibleName('Worked');
  expect(screen.queryByRole('button', { name: 'Show the failed step', hidden: true })).not.toBeInTheDocument();
  // They are steps of one run with the calls that came after: its row counts them and stays closed.
  const run = screen.getByTestId('chat-step-group-bad-0');
  expect(run).toHaveAttribute('data-state', 'closed');
  expect(within(run).getByTestId('chat-step-group-bad-0-toggle')).toHaveAccessibleName(/, 6 failed$/);
  fireEvent.click(screen.getByTestId('chat-step-group-bad-0-toggle'));
  for (const failure of failures) expect(row(failure.toolCallId)).toHaveAttribute('aria-expanded', 'false');
});

it('keeps the record and command group neutral and marks the failed command itself', () => {
  render(
    <TurnFixture
      rootId="aggregate-tone"
      messages={[
        prompt('Check the project', 'hi', { facts: { durationMs: 124_000 } }),
        assistant([bash('ok', 'pwd'), bash('bad', 'pnpm lint', failed)], 'message', {
          stamps: [stamp('hi', 'work'), stamp('hi', 'work', { outcome: 'failed' })],
        }),
      ]}
    />,
  );
  const record = header();
  const group = screen.getByTestId('chat-step-group-ok-toggle');
  const step = row('bad');
  expect(record).toHaveAccessibleName('Worked for 2m 04s');
  expect(group).toHaveAccessibleName(/Ran 2 commands, 1 failed/);
  expect(step).toHaveAccessibleName(/Failed to run pnpm lint/);
  expect(step.querySelector('[data-slot=trace-line]')).toHaveAttribute('data-status', 'error');
  expect(group.querySelector('[data-status=error]')).toBeNull();
  expect(record.querySelector('[data-status=error]')).toBeNull();
});

it('opens only the last of two consecutive failures, and the run that holds them', () => {
  const steps = [bash('first', 'ls', failed), bash('last', 'pwd', failed)];
  render(<TurnFixture rootId="two-failures" messages={[user('Hi'), assistant(steps)]} />);
  expect(screen.getByTestId('chat-step-group-first')).toHaveAttribute('data-state', 'open');
  expect(row('first')).toHaveAttribute('aria-expanded', 'false');
  expect(row('last')).toHaveAttribute('aria-expanded', 'true');
});

it('keeps a failed run the viewer closed closed when an older page puts a call in front of it', () => {
  const plain = {
    owned: true,
    viewportElement: { current: null },
    isFollowing: () => true,
    beginInteraction: () => () => undefined,
  };
  const props = { rootId: 'run-prepend', scroll: plain };
  const tail = assistant([bash('ok', 'ls'), bash('bad', 'pwd', failed)], 'tail');
  const view = render(<TurnFixture {...props} messages={[tail]} />);
  // The turn ended on the failure, so its run opened by itself; the viewer closes it.
  expect(screen.getByTestId('chat-step-group-ok')).toHaveAttribute('data-state', 'open');
  fireEvent.click(screen.getByTestId('chat-step-group-ok-toggle'));
  expect(screen.getByTestId('chat-step-group-ok')).toHaveAttribute('data-state', 'closed');

  // An older page brings the message before it: its call is now the run's first.
  view.rerender(<TurnFixture {...props} messages={[user('Hi'), assistant([bash('older', 'pwd')], 'older'), tail]} />);
  const run = screen.getByTestId('chat-step-group-older');
  expect(within(run).getByTestId('chat-step-group-older-toggle')).toHaveAccessibleName(/, 1 failed$/);
  expect(run).toHaveAttribute('data-state', 'closed');
});

it('preserves manual open and close choices when the live turn ends', () => {
  const steps = [bash('manual', 'ls', failed), bash('closed', 'pwd', failed), bash('last', 'git status', failed)];
  const messages = [user('Hi'), assistant(steps)];
  const view = render(<TurnFixture rootId="manual" messages={messages} isRunning />);
  fireEvent.click(screen.getByTestId('chat-step-group-manual-toggle'));
  expect(row('last')).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(row('manual'));
  fireEvent.click(row('last'));
  fireEvent.click(row('last'));
  view.rerender(<TurnFixture rootId="manual" messages={messages} isRunning={false} />);
  expect(row('manual')).toHaveAttribute('aria-expanded', 'true');
  expect(row('closed')).toHaveAttribute('aria-expanded', 'false');
  expect(row('last')).toHaveAttribute('aria-expanded', 'false');
});

const delegatedLaunch = () =>
  tool({
    toolCallId: 'task',
    toolName: 'mcp__mainframe__delegate_task',
    args: { task: 'Do the check' },
    result: JSON.stringify({ taskId: 't', childChatId: 'kid', status: 'running' }),
  });

const taskResult = (status: string) =>
  user(`<mainframe-task-result task="t" chat="kid" status="${status}">Done</mainframe-task-result>`, 'delivered');

it('opens Bash when a later delegated launch ends cancelled', () => {
  useUiPrefs.setState({ finishedWork: 'open' });
  const messages = [user('Hi'), assistant([bash('bash', 'ls', failed), delegatedLaunch()]), taskResult('cancelled')];
  render(<TurnFixture rootId={'stopped-delegation'} messages={messages} />);
  expect(screen.getByTestId('chat-row-bash-toggle')).toHaveAttribute('aria-expanded', 'true');
});

it('keeps Bash closed after a later async sub-agent completes', async () => {
  useUiPrefs.setState({ finishedWork: 'open' });
  const task = { id: 'bg', kind: 'agent', toolUseId: 'agent', status: 'running', startedAt: 1 };
  vi.mocked(listBackgroundTasks).mockResolvedValue([task] as never);
  const messages = [
    user('Hi'),
    assistant([
      bash('bash', 'ls', failed),
      tool({ toolCallId: 'agent', toolName: 'Task', result: 'Async agent launched successfully.' }),
    ]),
  ];
  const view = render(<TurnFixture rootId={'async-completion'} messages={messages} extras={extrasWith(background)} />);
  await waitFor(() => expect(screen.getByTestId('chat-row-agent-receipt')).toHaveTextContent('running'));
  expect(header()).toHaveAccessibleName('Worked, 1 agent');
  expect(screen.getByTestId('chat-row-bash-toggle')).toHaveAttribute('aria-expanded', 'false');

  vi.mocked(listBackgroundTasks).mockResolvedValue([{ ...task, status: 'completed' }] as never);
  view.rerender(<TurnFixture rootId={'async-completion'} messages={messages} extras={extrasWith({})} />);
  await waitFor(() => expect(screen.queryByTestId('chat-row-agent-receipt')?.textContent ?? '').not.toMatch(/running/));
  expect(screen.getByTestId('chat-row-bash-toggle')).toHaveAttribute('aria-expanded', 'false');
});

it('keeps its automatic choice when a later child failure arrives and an older page changes the turn key', async () => {
  useUiPrefs.setState({ finishedWork: 'open' });
  const props = { rootId: 'late-child-result' };
  const tail = assistant([bash('bash', 'ls', failed)]);
  const launch = assistant([delegatedLaunch()], 'launch');
  const view = render(<TurnFixture {...props} messages={[tail]} />);
  expect(screen.getByTestId('chat-row-bash-toggle')).toHaveAttribute('aria-expanded', 'true');

  view.rerender(<TurnFixture {...props} messages={[tail, launch, taskResult('failed')]} />);
  expect(screen.getByTestId('chat-row-bash-toggle')).toHaveAttribute('aria-expanded', 'true');
  await waitFor(() =>
    expect(screen.getByTestId('chat-tool-delegate-task-card-toggle')).toHaveAttribute('aria-expanded', 'false'),
  );

  view.unmount();
  render(
    <TurnFixture
      {...props}
      messages={[user('Hi'), assistant([bash('older', 'pwd')], 'older'), { ...tail }, launch, taskResult('failed')]}
    />,
  );
  expect(screen.getByTestId('chat-row-bash-toggle')).toHaveAttribute('aria-expanded', 'true');
  await waitFor(() =>
    expect(screen.getByTestId('chat-tool-delegate-task-card-toggle')).toHaveAttribute('aria-expanded', 'false'),
  );
});

it.each([
  [failed, 'true'],
  [{}, 'false'],
] as const)('uses a finished sub-agent’s final step to decide what opens (%o)', (ending, open) => {
  const messages = [
    user('Review the diff', 'prompt'),
    assistant([bash('earlier', 'ls', failed)], 'first'),
    assistant([bash('later', 'pwd', ending)], 'second'),
  ];
  const task = tool({ toolCallId: 'inner-agent', toolName: 'Task', result: 'Done', messages });
  render(<TurnFixture rootId={`inner-agent-${open}`} messages={[user('Hi'), assistant([task])]} />);
  fireEvent.click(row('inner-agent'));
  expect(row('earlier')).toHaveAttribute('aria-expanded', 'false');
  expect(row('later')).toHaveAttribute('aria-expanded', open);
});

it.each([
  ['completed', 'false'],
  ['cancelled', 'true'],
])('waits for the unlisted delegation to settle as %s', async (status, expanded) => {
  const messages = [user('Hi'), assistant([bash('bash', 'ls', failed), delegatedLaunch()])];
  const rootId = `unlisted-${status}`;
  const view = render(<TurnFixture rootId={rootId} messages={messages} />);
  expect(row('bash')).toHaveAttribute('aria-expanded', 'false');
  view.rerender(<TurnFixture rootId={rootId} messages={[...messages, taskResult(status)]} />);
  const receipt = status === 'completed' ? 'completed' : 'stopped';
  await waitFor(() => expect(screen.getByTestId('chat-tool-delegate-task-card')).toHaveTextContent(receipt));
  expect(row('bash')).toHaveAttribute('aria-expanded', expanded);
});

it('opens the earlier failure after cancellation', () => {
  const failedLaunch = { ...delegatedLaunch(), ...failed, toolCallId: 'failed-task' };
  const stamps = [stamp('hi', 'work', { outcome: 'retried' }), stamp('hi', 'work')];
  const messages = [
    user('Hi'),
    assistant([failedLaunch, delegatedLaunch()], 'message', { stamps }),
    taskResult('cancelled'),
  ];
  render(<TurnFixture rootId="retry-launch" messages={messages} />);
  expect(header()).toHaveAccessibleName('Worked, 2 agents');
  expect(within(screen.getAllByTestId('chat-tool-delegate-task-card')[0]!).getByRole('button')).toHaveAttribute(
    'aria-expanded',
    'true',
  );
});

it('keeps failures closed while the historical child outcome is unknown', () => {
  const child = tool({
    toolCallId: 'unknown-child',
    toolName: 'Task',
    result: 'Launched',
    providerMetadata: { mainframe: { subagentFact: { status: 'unknown' } } },
  });
  const messages = [user('Hi'), assistant([child, bash('bad', 'ls', failed)])];
  render(<TurnFixture rootId="unresolved-historical-agent" messages={messages} />);
  expect(row('bad')).toHaveAttribute('aria-expanded', 'false');
  expect(row('unknown-child')).toHaveAttribute('aria-expanded', 'false');
});
