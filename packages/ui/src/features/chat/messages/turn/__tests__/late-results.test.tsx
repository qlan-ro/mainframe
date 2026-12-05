// @vitest-environment jsdom
/**
 * Work that outlived its turn and then ended (`completions.ts`, the daemon's `completes` stamps): a "Completed" row
 * in the turn that started it, whichever turn is current, and a turn the end wakes opens with "Agent finished" or
 * "Command finished", never with the hidden prompt or the delivered result as the viewer's message.
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { ThreadMessage } from '@assistant-ui/react';
import { useUiPrefs } from '@/store/ui-prefs';
import { TurnFixture, assistant, bash, plainList, prompt, stamps, text, tool } from './fixtures';

vi.mock('../../AssistantForkAction', () => ({ AssistantForkAction: () => null }));
vi.mock('@/lib/api/background-tasks', () => ({
  listBackgroundTasks: vi.fn().mockResolvedValue([]),
  readBackgroundTaskOutput: vi.fn().mockResolvedValue({ text: '', truncated: false }),
}));

let roots = 0;
beforeEach(() => {
  useUiPrefs.setState({ finishedWork: 'fold' });
  roots++;
});
const show = (messages: ThreadMessage[]) =>
  render(<TurnFixture rootId={`late-${roots}`} messages={messages} isRunning={false} />);
const records = () => screen.getAllByTestId(/^chat-work-toggle-/);

const agent = tool({
  toolCallId: 'agent',
  toolName: 'Task',
  args: { description: 'Review the diff', prompt: 'Look', run_in_background: true },
  result: 'Async agent launched successfully.',
});
const delegate = tool({
  toolCallId: 'task',
  toolName: 'mcp__mainframe__delegate_task',
  args: { title: 'Audit the docs', task: 'Read every page' },
  result: JSON.stringify({ taskId: 't1', childChatId: 'kid', status: 'running' }),
});
const server = bash('srv', 'pnpm dev', {
  args: { command: 'pnpm dev', description: 'Start the dev server', run_in_background: true },
  result: 'Command running in background with ID: b1',
});

/** The turn that started the work, then a turn of the viewer's own while it ran. */
const launched = (step: ReturnType<typeof tool>) => [
  prompt('Go', 'u1', { facts: { end: 'finished' } }),
  assistant([step, text('Started it.')], 'a1', { stamps: stamps('u1', ['work', 'answer']) }),
  prompt('Meanwhile, what is 2 + 2?', 'u2', { facts: { end: 'finished' } }),
  assistant([bash('calc', 'echo 4'), text('4')], 'a2', { stamps: stamps('u2', ['work', 'answer']) }),
];

/** The reply to a hidden prompt: it opens a turn of its own and names the work that ended. */
const woken = (call: string, status: 'completed' | 'failed' | 'stopped', event = 'Background task finished') =>
  assistant([text('It is done.')], 'h1', {
    custom: { hiddenPromptEvent: event },
    stamps: stamps('h1', ['answer'], { completes: [{ call, status }] }),
  });

it('lands the Completed row in the turn that started the work, not the newer one, and opens the woken turn by name', () => {
  show([...launched(agent), woken('agent', 'completed')]);
  // The woken turn opens with what finished, by the task's own name.
  expect(screen.getByTestId('chat-finished-agent')).toHaveTextContent('Agent finished: Review the diff');
  expect(screen.queryByText('Background task finished')).toBeNull();
  // Nothing in the newer turn of the viewer's own.
  const [first, second] = records();
  fireEvent.click(second!);
  expect(screen.queryByTestId('chat-completed-agent')).toBeNull();
  // In the launching turn's record, next to the step that started it.
  fireEvent.click(first!);
  const row = screen.getByTestId('chat-completed-agent');
  expect(row).toHaveTextContent('Completed: Review the diff');
  expect(row.closest('[data-work-turn]')!.previousElementSibling).toContainElement(
    screen.getByTestId('chat-row-agent'),
  );
});

it('says Failed and Stopped as the end says', () => {
  show([...launched(agent), woken('agent', 'failed')]);
  fireEvent.click(records()[0]!);
  expect(screen.getByTestId('chat-completed-agent')).toHaveTextContent('Failed: Review the diff');
  expect(screen.getByTestId('chat-finished-agent')).toHaveTextContent('Agent failed: Review the diff');
});

it('ends a background command’s own row and opens the woken turn with “Command finished”', () => {
  show([...launched(server), woken('srv', 'completed')]);
  expect(screen.getByTestId('chat-finished-srv')).toHaveTextContent('Command finished: Start the dev server');
  fireEvent.click(records()[0]!);
  expect(screen.getByTestId('chat-completed-srv')).toHaveTextContent('Completed: Start the dev server');
  expect(screen.getByTestId('chat-row-srv-receipt')).toHaveTextContent('finished in the background');
});

it('draws a delivered task result as the line its turn opens with, never as the viewer’s message', () => {
  const delivered = prompt(
    '<mainframe-task-result task="t1" chat="kid" status="completed">All pages read.</mainframe-task-result>',
    'r1',
    { completes: [{ call: 'task', status: 'completed' }] },
  );
  show([
    ...launched(delegate),
    delivered,
    assistant([text('The audit is in.')], 'a3', { stamps: stamps('r1', ['answer']) }),
  ]);
  const opener = screen.getByTestId('chat-finished-task');
  expect(opener).toHaveTextContent('Agent finished: Audit the docs');
  expect(screen.queryByText(/mainframe-task-result/)).toBeNull();
  expect(screen.getAllByTestId('chat-user-message')).toHaveLength(2);
  fireEvent.click(records()[0]!);
  expect(screen.getByTestId('chat-completed-task')).toHaveTextContent('Completed: Audit the docs');
});

it('keeps what came back on the opening line when the task’s own row is not loaded', () => {
  const delivered = prompt(
    '<mainframe-task-result task="t9" chat="kid" status="failed">The build broke.</mainframe-task-result>',
    'r1',
  );
  show([delivered, assistant([text('I will look.')], 'a3', { stamps: stamps('r1', ['answer']) })]);
  const opener = screen.getByTestId('chat-finished-task:t9');
  expect(opener).toHaveTextContent('Agent failed: kid');
  fireEvent.click(opener);
  expect(within(screen.getByTestId('chat-finished-task:t9-body')).getByText('The build broke.')).toBeVisible();
  expect(screen.queryAllByTestId('chat-user-message')).toHaveLength(0);
});

it('names the work by the hidden prompt’s words when its launching turn is not loaded', () => {
  show([woken('elsewhere', 'completed', 'Agent "Survey" finished')]);
  expect(screen.getByTestId('chat-finished-elsewhere')).toHaveTextContent('Agent finished: Agent "Survey" finished');
});

it('names a command whose launching turn is not loaded as a command, by the label its end carries, before and after the turn loads', () => {
  const woke = assistant([text('The server is up.')], 'h1', {
    custom: { hiddenPromptEvent: 'Background command "pnpm dev" completed' },
    stamps: stamps('h1', ['answer'], {
      completes: [{ call: 'srv', status: 'completed', kind: 'command', label: 'Start the dev server' }],
    }),
  });
  const view = show([woke]);
  expect(screen.getByTestId('chat-finished-srv')).toHaveTextContent('Command finished: Start the dev server');
  // The launching turn pages in: the line reads the same.
  view.rerender(<TurnFixture rootId={`late-${roots}`} messages={[...launched(server), woke]} isRunning={false} />);
  expect(screen.getByTestId('chat-finished-srv')).toHaveTextContent('Command finished: Start the dev server');
});

it('lands the Completed row when the launch joined a run of calls that began in an earlier message', () => {
  // The settled command joins the calls before it, a run the first message draws (`groupTurnSteps`).
  render(
    <TurnFixture
      rootId={`late-${roots}`}
      scroll={plainList()}
      isRunning={false}
      messages={[
        prompt('Go', 'u1', { facts: { end: 'finished' } }),
        assistant([bash('ls', 'ls'), bash('cat', 'cat a.ts')], 'a1', { stamps: stamps('u1', ['work', 'work']) }),
        assistant([server, text('Started it.')], 'a2', { stamps: stamps('u1', ['work', 'answer']) }),
        woken('srv', 'completed'),
      ]}
    />,
  );
  fireEvent.click(records()[0]!);
  expect(screen.getByTestId('chat-completed-srv')).toHaveTextContent('Completed: Start the dev server');
});

it('absorbs a steered result under the launch without an opener or a new turn record', () => {
  const result = prompt(
    '<mainframe-task-result task="t1" chat="kid" status="completed">All pages read.</mainframe-task-result>',
    'r1',
    { turn: 'u2', absorbedBy: ['task'], completes: [{ call: 'task', status: 'completed' }] },
    { steered: true },
  );
  show([
    ...launched(delegate),
    result,
    assistant([text('The audit is in.')], 'a3', { stamps: stamps('u2', ['answer']) }),
  ]);
  expect(screen.queryByTestId('chat-finished-opener')).toBeNull();
  expect(records()).toHaveLength(2);
  fireEvent.click(records()[0]!);
  expect(screen.getByTestId('chat-completed-task')).toHaveTextContent('Completed: Audit the docs');
});

it('keeps the result marker without an opener when the launching call is outside the history window', () => {
  const result = prompt(
    '<mainframe-task-result task="t1" chat="kid" status="completed">All pages read.</mainframe-task-result>',
    'r1',
    { turn: 'u2', absorbedBy: ['task'], completes: [{ call: 'task', status: 'completed' }] },
    { steered: true },
  );
  show([
    prompt('Continue the audit', 'u2', {}),
    result,
    assistant([text('The audit is in.')], 'a3', { stamps: stamps('u2', ['answer']) }),
  ]);
  expect(screen.queryByTestId('chat-finished-opener')).toBeNull();
  expect(screen.getByTestId('chat-task-result-t1')).toBeInTheDocument();
});
