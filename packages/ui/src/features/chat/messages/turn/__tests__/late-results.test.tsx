/**
 * Work that outlived its turn and then ended (`completions.ts`, the daemon's `completes` stamps): a "Completed" row
 * in the turn that started it, whichever turn is current, and a turn the end wakes opens with "Agent finished" or
 * "Command finished", never with the hidden prompt or the delivered result as the viewer's message.
 */
import { fireEvent, screen, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { TurnItemMeta } from '@qlan-ro/mainframe-types';
import { useUiPrefs } from '@/store/ui-prefs';
import { assistant, bash, chatWork, plainList, prompt, stamps, text, tool } from './fixtures';
import { show } from './transcript-harness';

vi.mock('../../AssistantForkAction', () => ({ AssistantForkAction: () => null }));
vi.mock('@/lib/api/background-tasks', () => ({
  listBackgroundTasks: vi.fn().mockResolvedValue([]),
  readBackgroundTaskOutput: vi.fn().mockResolvedValue({ text: '', truncated: false }),
}));

beforeEach(() => useUiPrefs.setState({ finishedWork: 'fold' }));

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
type Completion = NonNullable<TurnItemMeta['completes']>[number];
/** The reply to a hidden prompt: it opens a turn of its own and names the work that ended. */
const woken = (end: Completion, event = 'Background task finished') =>
  assistant([text('It is done.')], 'h1', {
    custom: { hiddenPromptEvent: event },
    stamps: stamps('h1', ['answer'], { completes: [end] }),
  });
const delivered = (task: string, status: string, more: object = {}, custom: object = {}) =>
  prompt(
    `<mainframe-task-result task="${task}" chat="kid" status="${status}">The build broke.</mainframe-task-result>`,
    'r1',
    more,
    custom,
  );
const reply = (turn: string) => assistant([text('I will look.')], 'a3', { stamps: stamps(turn, ['answer']) });
const opener = (id: string) => screen.getByTestId(`chat-finished-${id}`);
const completed = (id: string) => screen.getByTestId(`chat-completed-${id}`);

it.each([
  ['agent', agent, 'completed', 'Agent finished: Review the diff', 'Completed: Review the diff'],
  ['agent', agent, 'failed', 'Agent failed: Review the diff', 'Failed: Review the diff'],
  ['agent', agent, 'stopped', 'Agent stopped: Review the diff', 'Stopped: Review the diff'],
  ['srv', server, 'completed', 'Command finished: Start the dev server', 'Completed: Start the dev server'],
] as const)(
  'opens the turn the end of %s woke by name, and lands its end where it started (%#)',
  (call, step, status, opens, lands) => {
    show([...launched(step), woken({ call, status })]);
    expect(opener(call)).toHaveTextContent(opens);
    expect(screen.queryByText('Background task finished')).toBeNull();
    // Nothing in the newer turn of the viewer's own.
    const [first, second] = chatWork();
    fireEvent.click(second!);
    expect(screen.queryByTestId(`chat-completed-${call}`)).toBeNull();
    // In the launching turn's record, next to the step that started it.
    fireEvent.click(first!);
    expect(completed(call)).toHaveTextContent(lands);
    expect(completed(call).closest('[data-work-turn]')!.previousElementSibling).toContainElement(
      screen.getByTestId(`chat-row-${call}`),
    );
  },
);

it.each([
  ['completed', 'completed', 'Agent finished: Audit the docs', 'Completed: Audit the docs'],
  ['cancelled', 'stopped', 'You stopped Audit the docs', 'Stopped: Audit the docs'],
  ['interrupted', 'stopped', 'Agent stopped: Audit the docs', 'Stopped: Audit the docs'],
])('opens a turn with its delivered %s task result, never with the viewer’s message', (status, end, opens, lands) => {
  const completes = [{ call: 'task', status: end }];
  show([...launched(delegate), delivered('t1', status, { completes }), reply('r1')]);
  expect(opener('task')).toHaveTextContent(opens);
  expect(screen.queryByText(/mainframe-task-result/)).toBeNull();
  expect(screen.getAllByTestId('chat-user-message')).toHaveLength(2);
  fireEvent.click(chatWork()[0]!);
  expect(completed('task')).toHaveTextContent(lands);
});

it('keeps what came back on the opening line when the task’s own row is not loaded', () => {
  show([delivered('t9', 'failed'), reply('r1')]);
  expect(opener('task:t9')).toHaveTextContent('Agent failed: kid');
  fireEvent.click(opener('task:t9'));
  expect(within(screen.getByTestId('chat-finished-task:t9-body')).getByText('The build broke.')).toBeVisible();
  expect(screen.queryAllByTestId('chat-user-message')).toHaveLength(0);
});

it.each([
  [
    'by the hidden prompt’s words, then by its call',
    agent,
    { call: 'agent', status: 'completed' },
    'Agent finished: Agent "Survey" finished',
    'Agent finished: Review the diff',
  ],
  [
    'by the kind and label its end carries',
    server,
    { call: 'srv', status: 'completed', kind: 'command', label: 'Start the dev server' },
    'Command finished: Start the dev server',
    'Command finished: Start the dev server',
  ],
] as const)('names work before and after its launching turn loads: %s', (_how, step, end, before, after) => {
  const woke = woken(end, 'Agent "Survey" finished');
  const { update } = show([woke]);
  expect(opener(end.call)).toHaveTextContent(before);
  update([...launched(step), woke]);
  expect(opener(end.call)).toHaveTextContent(after);
});

it('ends a command whose launch joined a run of calls that began in an earlier message, in its own row too', () => {
  // The settled command joins the calls before it, a run the first message draws (`groupTurnSteps`).
  show(
    [
      prompt('Go', 'u1', { facts: { end: 'finished' } }),
      assistant([bash('ls', 'ls'), bash('cat', 'cat a.ts')], 'a1', { stamps: stamps('u1', ['work', 'work']) }),
      assistant([server, text('Started it.')], 'a2', { stamps: stamps('u1', ['work', 'answer']) }),
      woken({ call: 'srv', status: 'completed' }),
    ],
    { scroll: plainList() },
  );
  fireEvent.click(chatWork()[0]!);
  expect(completed('srv')).toHaveTextContent('Completed: Start the dev server');
  fireEvent.click(screen.getByTestId('chat-step-group-ls-toggle'));
  expect(screen.getByTestId('chat-row-srv-receipt')).toHaveTextContent('finished in the background');
});

it('absorbs a steered result under its launch, or keeps it as a marker when that is not loaded, without an opener', () => {
  const more = { turn: 'u2', absorbedBy: ['task'], completes: [{ call: 'task', status: 'failed' as const }] };
  const steered = [delivered('t1', 'failed', more, { steered: true }), reply('u2')];
  const { update } = show([prompt('Continue the audit', 'u2', {}), ...steered]);
  expect(screen.queryByTestId(/^chat-finished-/)).toBeNull();
  expect(screen.getByTestId('chat-task-result-t1')).toBeInTheDocument();

  update([...launched(delegate), ...steered]);
  expect(screen.queryByTestId(/^chat-finished-/)).toBeNull();
  expect(chatWork()).toHaveLength(2);
  fireEvent.click(chatWork()[0]!);
  expect(completed('task')).toHaveTextContent('Failed: Audit the docs');
});

it('keeps both answers visible across a hidden notification that names no work, with the earlier work folded', () => {
  show([
    prompt('Check the project', 'u1', { facts: { durationMs: 6000 } }),
    assistant([bash('checks', 'ls'), text('The detailed answer')], 'first', {
      stamps: stamps('u1', ['work', 'answer']),
    }),
    // The background reply opens the turn's next part.
    assistant([text('The later reply')], 'second', {
      custom: { hiddenPromptEvent: 'Background task finished' },
      stamps: stamps('u1', ['answer'], { part: 1 }),
    }),
  ]);
  expect(chatWork()).toHaveLength(1);
  expect(chatWork()[0]).toHaveAccessibleName(/Worked for 6s/);
  expect(chatWork()[0]).toHaveAttribute('aria-expanded', 'false');
  for (const shown of ['The detailed answer', 'Background task finished', 'The later reply'])
    expect(screen.getByText(shown)).toBeVisible();
});

it.each([
  ['limit', 'itself', /^Continued by itself at .+, after the limit$/],
  ['restart', 'person', /^Continued at .+, after a restart/],
])('says where a chat went on after a %s, not as the viewer’s message', (after, by, words) => {
  const text = `<mainframe-continue after="${after}" at="1767020400000" by="${by}">\nGo on.\n</mainframe-continue>`;
  show([prompt(text, 'u9', { custom: {} }), reply('r1')]);
  expect(screen.getByTestId('chat-continued')).toHaveTextContent(words);
  expect(screen.queryAllByText('Go on.')).toHaveLength(after === 'restart' ? 1 : 0);
  expect(screen.queryAllByTestId('chat-user-message')).toHaveLength(0);
});
