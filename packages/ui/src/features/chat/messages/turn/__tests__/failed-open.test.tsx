/** Which failure opens on its error by itself: the one a turn ended on, until the viewer says otherwise. */
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { ToolCallMessagePart } from '@assistant-ui/react';
import { useUiPrefs } from '@/store/ui-prefs';
import { extrasWith, listTask } from './background-tasks';
import { assistant, bash, failed, plainList, prompt, stamp, tool, user } from './fixtures';
import { header, show } from './transcript-harness';

vi.mock('../../AssistantForkAction', () => ({ AssistantForkAction: () => null }));
vi.mock('@/lib/api/background-tasks', () => ({ listBackgroundTasks: vi.fn(), readBackgroundTaskOutput: vi.fn() }));

// The task's own chat has no daemon here; its row and its Result are the real ones.
vi.mock('../../../orchestration/TaskChatSteps', () => ({
  TaskChatSteps: () => <div data-testid="task-steps" />,
  RunningTaskPreview: () => null,
}));

const toggle = (id: string) => screen.getByTestId(`chat-row-${id}-toggle`);
const expanded = (id: string) => toggle(id).getAttribute('aria-expanded') === 'true';
const run = (id: string) => screen.getByTestId(`chat-step-group-${id}`);
const runToggle = (id: string) => screen.getByTestId(`chat-step-group-${id}-toggle`);
const tasks = () =>
  screen.getAllByTestId('chat-tool-delegate-task-card-toggle').map((card) => card.getAttribute('aria-expanded'));

beforeEach(() => useUiPrefs.setState({ finishedWork: 'open' }));

it('keeps failures closed after later successes, and still counts them all', () => {
  const steps = [bash('bad-0', 'check', failed), bash('bad-1', 'check', failed), bash('one', 'ls'), bash('two', 'pwd')];
  const stamps = steps.map((step) => stamp('hi', 'work', step.isError ? { outcome: 'failed' } : {}));
  show([user('Hi'), assistant(steps, 'message', { stamps })]);
  expect(header()).toHaveAccessibleName('Worked');
  expect(screen.queryByRole('button', { name: 'Show the failed step', hidden: true })).toBeNull();
  expect(run('bad-0')).toHaveAttribute('data-state', 'closed');
  expect(runToggle('bad-0')).toHaveAccessibleName(/, 2 failed$/);
  fireEvent.click(runToggle('bad-0'));
  expect([expanded('bad-0'), expanded('bad-1')]).toEqual([false, false]);
});

it('opens the last of the failures a turn ends on and its run, and marks the command alone as failed', () => {
  const steps = [bash('first', 'ls', failed), bash('last', 'pnpm lint', failed)];
  const stamps = steps.map(() => stamp('hi', 'work', { outcome: 'failed' }));
  show([prompt('Hi', 'hi', { facts: { durationMs: 124_000 } }), assistant(steps, 'message', { stamps })]);
  expect(run('first')).toHaveAttribute('data-state', 'open');
  expect([expanded('first'), expanded('last')]).toEqual([false, true]);
  expect(toggle('last')).toHaveAccessibleName(/Failed to run pnpm lint/);
  expect(toggle('last').querySelector('[data-slot=trace-line]')).toHaveAttribute('data-status', 'error');
  expect(header()).toHaveAccessibleName('Worked for 2m 04s');
  expect(runToggle('first')).toHaveAccessibleName(/Ran 2 commands, 2 failed/);
  for (const neutral of [header(), runToggle('first')]) expect(neutral.querySelector('[data-status=error]')).toBeNull();
});

it('keeps a failed run the viewer closed closed when an older page puts a call in front of it', () => {
  const tail = assistant([bash('ok', 'ls'), bash('bad', 'pwd', failed)], 'tail');
  const { update } = show([tail], { scroll: plainList() });
  // The turn ended on the failure, so its run opened by itself; the viewer closes it.
  expect(run('ok')).toHaveAttribute('data-state', 'open');
  fireEvent.click(runToggle('ok'));
  expect(run('ok')).toHaveAttribute('data-state', 'closed');

  // An older page brings the message before it: its call is now the run's first.
  update([user('Hi'), assistant([bash('older', 'pwd')], 'older'), tail]);
  expect(runToggle('older')).toHaveAccessibleName(/, 1 failed$/);
  expect(run('older')).toHaveAttribute('data-state', 'closed');
});

it('preserves manual open and close choices when the live turn ends', () => {
  const steps = [bash('manual', 'ls', failed), bash('closed', 'pwd', failed), bash('last', 'git status', failed)];
  const messages = [user('Hi'), assistant(steps)];
  const { update } = show(messages, { isRunning: true });
  fireEvent.click(runToggle('manual'));
  expect(expanded('last')).toBe(false);
  fireEvent.click(toggle('manual'));
  fireEvent.click(toggle('last'));
  fireEvent.click(toggle('last'));
  update(messages, { isRunning: false });
  expect([expanded('manual'), expanded('closed'), expanded('last')]).toEqual([true, false, false]);
});

it.each([
  [failed, true],
  [{}, false],
])('decides by a sub-agent’s own last step whether it opens (%o)', (ending, open) => {
  const messages = [
    user('Review the diff', 'prompt'),
    assistant([bash('earlier', 'ls', failed)], 'first'),
    assistant([bash('later', 'pwd', ending)], 'second'),
  ];
  show([user('Hi'), assistant([tool({ toolCallId: 'inner-agent', toolName: 'Task', result: 'Done', messages })])]);
  fireEvent.click(toggle('inner-agent'));
  expect([expanded('earlier'), expanded('later')]).toEqual([false, open]);
  expect(screen.queryByTestId('chat-bash-output')?.textContent.includes('boom') ?? false).toBe(open);
  fireEvent.click(toggle('later'));
  expect(expanded('later')).toBe(!open);
});

it('keeps failures closed while the historical child outcome is unknown', () => {
  const providerMetadata = { mainframe: { subagentFact: { status: 'unknown' } } };
  const child = tool({ toolCallId: 'child', toolName: 'Task', result: 'Launched', providerMetadata });
  show([user('Hi'), assistant([child, bash('bad', 'ls', failed)])]);
  expect([expanded('child'), expanded('bad')]).toEqual([false, false]);
});

it('keeps Bash closed after a later async sub-agent completes', async () => {
  const receipt = () => screen.queryByTestId('chat-row-agent-receipt')?.textContent ?? '';
  const launch = tool({ toolCallId: 'agent', toolName: 'Task', result: 'Async agent launched successfully.' });
  const messages = [user('Hi'), assistant([bash('bash', 'ls', failed), launch])];
  listTask({ status: 'running' });
  const { update } = show(messages, { extras: extrasWith('agent') });
  await waitFor(() => expect(receipt()).toContain('running'));
  expect(header()).toHaveAccessibleName('Worked, 1 agent');
  expect(expanded('bash')).toBe(false);

  listTask({ status: 'completed' });
  update(messages, { extras: extrasWith() });
  await waitFor(() => expect(receipt()).not.toContain('running'));
  expect(expanded('bash')).toBe(false);
});

const delegated = (id = 't', status = 'running', more: Partial<ToolCallMessagePart> = {}) =>
  tool({
    toolCallId: id,
    toolName: 'mcp__mainframe__delegate_task',
    args: { task: 'Do the check' },
    result: JSON.stringify({ taskId: id, childChatId: `kid-${id}`, status }),
    ...more,
  });
const delivered = (status: string) =>
  user(`<mainframe-task-result task="t" chat="kid-t" status="${status}">Done</mainframe-task-result>`, 'delivered');

it.each([
  ['completed', 'completed', false],
  ['cancelled', 'stopped', true],
])('waits for a later delegation to settle: %s', async (status, receipt, open) => {
  const messages = [user('Hi'), assistant([bash('bash', 'ls', failed), delegated()])];
  const { update } = show(messages);
  expect(expanded('bash')).toBe(false);
  update([...messages, delivered(status)]);
  await waitFor(() => expect(screen.getByTestId('chat-tool-delegate-task-card')).toHaveTextContent(receipt));
  expect(expanded('bash')).toBe(open);
});

it.each([
  ['a later success', [delegated('bad', 'failed'), delegated('good', 'completed')], []],
  ['an earlier success', [delegated('good', 'completed'), delegated('bad', 'failed')], []],
  ['a later cancellation', [delegated('bad', '', failed), delegated()], [delivered('cancelled')]],
])('keeps a failed delegation closed on its line under the agents it ended with: %s', (_what, steps, after) => {
  show([user('Hi'), assistant(steps), ...after]);
  expect(header()).toHaveAccessibleName('Worked, 2 agents');
  // Only the failed one stays in sight under the agents that ended together.
  expect(tasks()).toEqual(['false']);
  fireEvent.click(screen.getByTestId(/^chat-agent-batch-.*-toggle$/));
  expect(tasks()).toEqual(['false', 'false']);
});

it('opens a failed delegation that stands alone', () => {
  show([user('Hi'), assistant([delegated('lone', 'failed')])]);
  expect(tasks()).toEqual(['true']);
});

it('keeps its automatic choice when a later child failure arrives and an older page changes the turn key', async () => {
  const tail = assistant([bash('bash', 'ls', failed)]);
  const launch = assistant([delegated()], 'launch');
  const { update, unmount } = show([tail], { rootId: 'late-child-result' });
  expect(expanded('bash')).toBe(true);

  update([tail, launch, delivered('failed')]);
  await waitFor(() => expect(tasks()).toEqual(['false']));
  expect(expanded('bash')).toBe(true);

  unmount();
  const older = [user('Hi'), assistant([bash('older', 'pwd')], 'older')];
  show([...older, { ...tail }, launch, delivered('failed')], { rootId: 'late-child-result' });
  await waitFor(() => expect(tasks()).toEqual(['false']));
  expect(expanded('bash')).toBe(true);
});
