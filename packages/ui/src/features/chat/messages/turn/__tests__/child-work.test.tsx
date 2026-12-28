/** Child work in its turn's record and in its own row, over the real transcript (T1e). */
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { ThreadMessage, ToolCallMessagePart } from '@assistant-ui/react';
import { listBackgroundTasks } from '@/lib/api/background-tasks';
import { useUiPrefs } from '@/store/ui-prefs';
import { extrasWith, listTask } from './background-tasks';
import { assistant, bash, chatWork, openAgentWork, running, text, tool, user } from './fixtures';
import { show } from './transcript-harness';

vi.mock('../../AssistantForkAction', () => ({ AssistantForkAction: () => null }));
vi.mock('@/lib/api/background-tasks', () => ({ listBackgroundTasks: vi.fn(), readBackgroundTaskOutput: vi.fn() }));

const agent = (overrides: Partial<ToolCallMessagePart> = {}) =>
  tool({
    toolCallId: 'agent',
    toolName: 'Task',
    args: { subagent_type: 'code-reviewer', description: 'Review the diff', prompt: 'Review it' },
    result: 'Looks right.',
    messages: [
      user('Review it', 'p'),
      assistant([bash('inner', 'git diff'), text('Looks right.')], 'inner-message'),
    ] as ThreadMessage[],
    ...overrides,
  });
const launched = agent({ result: 'Async agent launched successfully.' });
const turn = (...steps: ToolCallMessagePart[]) => [user('Hi'), assistant([...steps, text('Done')])];
const header = () => chatWork()[0]!;
const isOpen = () => header().getAttribute('aria-expanded') === 'true';
const receipt = () => screen.getByTestId('chat-row-agent-receipt');

beforeEach(() => {
  useUiPrefs.setState({ finishedWork: 'fold' });
  vi.mocked(listBackgroundTasks).mockReset().mockResolvedValue([]);
});

it('folds a turn whose agent has finished, counts it, and opens on it from the count', async () => {
  Element.prototype.scrollIntoView = vi.fn();
  show(turn(agent()));
  expect(isOpen()).toBe(false);
  expect(header()).toHaveAccessibleName('Worked, 1 agent');
  const count = screen.getByRole('button', { name: '1 agent: show it' });
  expect(count).toHaveTextContent('1 agent');
  fireEvent.click(count);
  await waitFor(() => expect(screen.getByTestId('chat-row-agent-toggle')).toHaveFocus());
  expect(screen.getByTestId('chat-row-agent')).toHaveAttribute('data-activity-flash');
});

it('counts several agents in the plural, and not while the turn runs: their own cards say so', async () => {
  const both = (over: object) => [user('Hi'), assistant([agent(over), agent({ ...over, toolCallId: 'other' })], 'a')];
  const { update } = show(both({}), { isRunning: false });
  expect(screen.getByRole('button', { name: '2 agents: show them' })).toBeVisible();
  update(both(running), { isRunning: true });
  await waitFor(() => expect(screen.queryByRole('button', { name: /^2 agents/ })).toBeNull());
  expect(screen.getByTestId('chat-thread-running-text')).toHaveTextContent(/^$/);
});

it('folds once its model stopped though an agent runs in the background: only the agent’s row says so', async () => {
  listTask({ status: 'running' });
  const { update } = show(turn(launched), { extras: extrasWith('agent') });
  expect(isOpen()).toBe(false);
  await screen.findByRole('button', { name: '1 agent: show it' });
  expect(header()).toHaveAccessibleName('Worked, 1 agent');
  expect(header().closest('[data-work-state]')).toHaveAttribute('data-work-state', 'neutral');
  fireEvent.click(header());
  expect(receipt()).toHaveTextContent('running');
  fireEvent.click(header());

  // Nothing runs any more: the list is asked how it ended.
  listTask({ status: 'stopped' });
  update(turn(launched), { extras: extrasWith() });
  expect(isOpen()).toBe(false);
  fireEvent.click(header());
  await waitFor(() => expect(receipt()).toHaveTextContent('stopped'));
});

it.each([
  ['a launched agent', launched, 'stopped', 'Stopped'],
  ['a launched agent', launched, 'failed', 'Failed'],
  // An open call holds the turn open until the list says how it ended.
  ['an open call', agent(running), 'stopped', 'Stopped'],
  ['an open call', agent(running), 'failed', 'Failed'],
])('reads %s the list says %s as that, never as done, and folds', async (_what, call, status, verb) => {
  listTask({ status });
  show(turn(call), { extras: extrasWith() });
  expect(isOpen()).toBe(call !== launched);
  await waitFor(() => expect(isOpen()).toBe(false));
  expect(header()).toHaveAccessibleName('Worked, 1 agent');
  fireEvent.click(header());
  await waitFor(() => expect(receipt()).toHaveTextContent(status));
  expect(screen.getByTestId('chat-row-agent')).toHaveTextContent(`${verb}: code-reviewer`);
});

it.each([
  ['an agent', 'chat-row-agent', agent(running), 'code-reviewer'],
  [
    'a delegated task',
    'chat-tool-delegate-task-card',
    tool({ toolCallId: 'task', toolName: 'mcp__mainframe__delegate_task', args: { task: 'x' }, ...running }),
    'Delegated',
  ],
])('claims neither work nor an end for %s whose session was killed', (_what, testId, call, name) => {
  show(turn(call));
  // A step's outcome is unknown, so the neutral turn stays open.
  expect(isOpen()).toBe(true);
  expect(header()).toHaveAccessibleName('Worked, 1 agent');
  expect(screen.getByTestId(testId)).toHaveTextContent(`No result recorded: ${name}`);
  expect(screen.getByTestId(testId)).not.toHaveTextContent(/stopped/i);
  expect(screen.getByTestId(testId).querySelector('.animate-spin')).toBeNull();
});

it('says a turn waits on you when its agent does: while it runs in its progress, then in its record', async () => {
  const messages = [assistant([bash('inner', 'rm x', running)], 'm')] as ThreadMessage[];
  const waiting = agent({ ...running, messages });
  const { update } = show([user('Hi'), assistant([waiting], 'a', { running: true })], {
    pending: ['inner'],
    isRunning: true,
  });
  expect(await screen.findByTestId('chat-thread-running-text')).toHaveTextContent('Waiting on you');
  expect(screen.queryByTestId(/^chat-work-toggle-/)).toBeNull();
  const ended = [user('Hi'), assistant([waiting], 'a'), user('More', 'u2'), assistant([text('Ok')], 'b')];
  update(ended, { isRunning: false });
  await screen.findByRole('button', { name: '1 agent · 1 needs you: show the one that needs you' });
});

it('opens an agent on the model its call chose, its prompt, its steps as rows and its answer', () => {
  const args = { subagent_type: 'code-reviewer', prompt: 'Review it' };
  show(turn(agent({ args: { ...args, model: 'opus' } }), agent({ toolCallId: 'plain', args, messages: [] })));
  fireEvent.click(header());
  fireEvent.click(screen.getByTestId('chat-agent-batch-agent-toggle'));
  fireEvent.click(screen.getByTestId('chat-row-agent-toggle'));
  openAgentWork();
  expect(screen.getByTestId('chat-agent-model')).toHaveTextContent('Model opus');
  expect(screen.getByTestId('chat-agent-prompt')).toHaveTextContent('Review it');
  expect(screen.getByTestId('chat-row-inner')).toHaveTextContent('git diff');
  expect(screen.getByTestId('chat-agent-result')).toHaveTextContent('Looks right.');
  fireEvent.click(screen.getByTestId('chat-row-plain-toggle'));
  expect(screen.getAllByTestId('chat-agent-model')).toHaveLength(1);
});

it('keeps the same call in two agents apart', () => {
  const inner = (id: string) =>
    agent({ toolCallId: id, messages: [assistant([bash('same', `echo ${id}`)], 'm')] as ThreadMessage[] });
  show(turn(inner('one'), inner('two')));
  fireEvent.click(header());
  fireEvent.click(screen.getByTestId('chat-agent-batch-one-toggle'));
  fireEvent.click(screen.getByTestId('chat-row-one-toggle'));
  fireEvent.click(screen.getByTestId('chat-row-two-toggle'));
  openAgentWork();
  const [first, second] = screen.getAllByTestId('chat-row-same-toggle');
  fireEvent.click(first!);
  expect(first).toHaveAttribute('aria-expanded', 'true');
  expect(second).toHaveAttribute('aria-expanded', 'false');
});

it('summarises siblings until the reader opens their list and request', () => {
  useUiPrefs.setState({ finishedWork: 'open' });
  show(turn(agent(), agent({ toolCallId: 'other' })));
  fireEvent.click(screen.getByTestId('chat-agent-batch-agent-toggle'));
  fireEvent.click(screen.getByTestId('chat-row-agent-toggle'));
  expect(screen.getByTestId('chat-agent-prompt')).toHaveTextContent('Asked: Review it');
});

it('folds agents that have all ended down to the one that failed', () => {
  useUiPrefs.setState({ finishedWork: 'open' });
  const broken = agent({ toolCallId: 'broken', result: 'pnpm is not installed', isError: true });
  show(turn(agent(), broken));
  expect(screen.getByTestId('chat-agent-batch-agent-toggle')).toHaveAttribute('aria-expanded', 'false');
  expect(screen.getByTestId('chat-agent-batch-agent-receipt')).toHaveTextContent('1 done, 1 failed');
  expect(screen.getByTestId('chat-row-broken')).toBeVisible();
  expect(screen.queryByTestId('chat-row-agent')).toBeNull();
  fireEvent.click(screen.getByTestId('chat-agent-batch-agent-toggle'));
  expect(screen.getAllByTestId('chat-row-broken')).toHaveLength(1);
  // One plain list: the task first, then who does it.
  expect(screen.getByTestId('chat-row-agent-toggle')).toHaveTextContent(/Review the diffcode-reviewer/);
});
