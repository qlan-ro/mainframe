/** Settled child work in the transcript. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { ThreadMessage, ToolCallMessagePart } from '@assistant-ui/react';
import { buildChatExtras } from '../../../runtime/chat-extras';
import { createChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import type { AcpChatController } from '../../../controller/acp-chat-controller';
import { listBackgroundTasks } from '@/lib/api/background-tasks';
import { useUiPrefs } from '@/store/ui-prefs';
import { TurnFixture, assistant, bash, text, tool, user, chatWork } from './fixtures';

vi.mock('../../AssistantForkAction', () => ({ AssistantForkAction: () => null }));
vi.mock('@/lib/api/background-tasks', () => ({
  listBackgroundTasks: vi.fn(),
  readBackgroundTaskOutput: vi.fn().mockResolvedValue({ text: 'output so far', truncated: false }),
}));

// The task's own chat has no daemon here; its row and its Result are the real ones.
vi.mock('../../../orchestration/TaskChatSteps', () => ({ TaskChatSteps: () => <div data-testid="task-steps" /> }));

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

function extrasWith(backgroundTasks: Record<string, object>) {
  const state = createChatThreadState('chat-fixture');
  return buildChatExtras({} as AcpChatController, 31415, { ...state, backgroundTasks } as typeof state);
}
const background = { bg: { id: 'bg', kind: 'agent', description: 'x', startedAt: 1 } };
const header = () => chatWork()[0]!;
const isOpen = () => header().getAttribute('aria-expanded') === 'true';
let roots = 0;

beforeEach(() => {
  useUiPrefs.setState({ finishedWork: 'fold' });
  vi.mocked(listBackgroundTasks).mockReset().mockResolvedValue([]);
  roots++;
});

it.each([
  ['stopped', 'stopped', 'Stopped'],
  ['failed', 'failed', 'Failed'],
] as const)('reads a background agent that %s after its call as that, never as done', async (status, word, name) => {
  vi.mocked(listBackgroundTasks).mockResolvedValue([
    { id: 'bg', kind: 'agent', toolUseId: 'agent', status, startedAt: 1 },
  ] as never);
  const launched = agent({ result: 'Async agent launched successfully.' });
  render(
    <TurnFixture
      rootId={`cw-${roots}`}
      messages={[user('Hi'), assistant([launched, text('Started')])]}
      extras={extrasWith({})}
    />,
  );
  fireEvent.click(header());
  await waitFor(() => expect(screen.getByTestId('chat-row-agent-receipt')).toHaveTextContent(word));
  expect(screen.getByTestId('chat-row-agent')).toHaveTextContent(`${name}: code-reviewer`);
  if (status === 'failed') expect(header()).toHaveAccessibleName(/^Worked, 1 agent/);
});

it('asks how the last background agent ended, once nothing runs', async () => {
  const running = { id: 'bg', kind: 'agent', toolUseId: 'agent', status: 'running', startedAt: 1 };
  vi.mocked(listBackgroundTasks).mockResolvedValue([running] as never);
  const messages = [user('Hi'), assistant([agent({ result: 'Async agent launched successfully.' }), text('Started')])];
  const view = render(<TurnFixture rootId={`cw-${roots}`} messages={messages} extras={extrasWith(background)} />);
  await waitFor(() => expect(header()).toHaveAccessibleName('Worked, 1 agent'));
  vi.mocked(listBackgroundTasks).mockResolvedValue([{ ...running, status: 'stopped' }] as never);
  view.rerender(<TurnFixture rootId={`cw-${roots}`} messages={messages} extras={extrasWith({})} />);
  await waitFor(() => expect(isOpen()).toBe(false));
  fireEvent.click(header());
  await waitFor(() => expect(screen.getByTestId('chat-row-agent-receipt')).toHaveTextContent('stopped'));
});

it.each([false, true])('opens a failed delegated task only when it follows the successful task (%s)', async (last) => {
  const task = (id: string, status: string) =>
    tool({
      toolCallId: id,
      toolName: 'mcp__mainframe__delegate_task',
      args: { task: id },
      result: JSON.stringify({ taskId: `t-${id}`, childChatId: `kid-${id}`, status }),
    });
  const bad = task('bad', 'failed');
  const good = task('good', 'completed');
  const steps = last ? [good, bad] : [bad, good];
  render(<TurnFixture rootId={`cw-${roots}`} messages={[user('Hi'), assistant([...steps, text('Done')])]} />);
  expect(header()).toHaveAccessibleName('Worked, 2 agents');
  fireEvent.click(header());
  const rows = screen.getAllByTestId('chat-tool-delegate-task-card-toggle');
  expect(rows[0]).toHaveAttribute('aria-expanded', 'false');
  expect(rows[1]).toHaveAttribute('aria-expanded', String(last));
  if (last) expect(await screen.findByTestId('task-steps')).toBeVisible();
});
