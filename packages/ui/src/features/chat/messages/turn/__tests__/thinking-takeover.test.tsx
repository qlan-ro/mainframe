/** Five quiet seconds after the last step of a running turn settled, its row says Thinking, until the turn moves on. */
import { act, fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ThreadMessage, ToolCallMessagePart } from '@assistant-ui/react';
import { useUiPrefs } from '@/store/ui-prefs';
import { assistant, bash, denied, failed, plainList, prompt, running, stamps, text, tool } from './fixtures';
import { show } from './transcript-harness';

vi.mock('../../AssistantForkAction', () => ({ AssistantForkAction: () => null }));
vi.mock('@/lib/api/background-tasks', () => ({
  listBackgroundTasks: vi.fn().mockResolvedValue([]),
  readBackgroundTaskOutput: vi.fn().mockResolvedValue(''),
}));

beforeEach(() => {
  vi.useFakeTimers();
  useUiPrefs.setState({ finishedWork: 'fold', showRunningSteps: false });
});
afterEach(() => vi.useRealTimers());

const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const plain = { isRunning: true, scroll: plainList() };
const asked = prompt('Check the project');
const work = (content: Parameters<typeof assistant>[0], id = 'tail', live = false) =>
  assistant(content, id, {
    running: live,
    stamps: stamps(
      'user',
      content.map(() => 'work' as const),
    ),
  });
const commentary = work([text('Checking the project.')], 'commentary');
const steer = prompt('Check this too', 'steer', { turn: 'user', part: 1 }, { queued: true, steered: true });
const group = [bash('a', 'ls'), bash('b', 'pwd')];
const guide = bash('b', 'cat README.md', { args: { command: 'cat README.md', description: 'Read the project guide' } });
const report = tool({
  toolCallId: 'a',
  toolName: 'Artifact',
  args: { action: 'publish', title: 'Weekly report' },
  result: 'Published at https://claude.ai/artifact/example',
});
const read = bash('b', 'sed -n 1,9p src/a.rs', {
  providerMetadata: { codex: { commandActions: [{ type: 'read', command: 'sed', name: 'a.rs', path: 'src/a.rs' }] } },
});

/** Each scenario's turn, its last step, and the words its row says until Thinking takes it over. */
it.each<[string, ThreadMessage[], RegExp]>([
  ['a group', [asked, work([group[0]!, guide])], /^Done: Read the project guide/],
  [
    'a group after commentary, by its Codex action',
    [asked, commentary, work([group[0]!, read])],
    /^Done: Read src\/a\.rs/,
  ],
  ['a group after a steered message', [asked, steer, work(group)], /^Done: Ran pwd/],
  [
    'a group under a thought with no words yet',
    [asked, work(group), work([{ type: 'reasoning', text: '' }], 'thought', true)],
    /^Done: Ran pwd/,
  ],
  ['a single command', [asked, work([bash('a', 'ls')], 'tail', true)], /^Done: Ran ls/],
  ['an artifact', [asked, work([report], 'tail', true)], /Weekly report/],
])('lets Thinking take over the row of %s that settled', async (_what, messages, words) => {
  const view = show(messages.slice(0, -1), plain);
  view.update(messages);
  const row = screen.getByTestId(/^chat-(step-group|row)-a$/);
  expect(row).toHaveTextContent(words);
  // The messages stay in their order: the row is under what came before it.
  const before = messages[messages.findIndex(({ id }) => id === 'tail') - 1]!;
  const above = row.closest('[data-message-id="tail"]')!.previousElementSibling!;
  expect(above).toHaveTextContent((before.content[0] as { text: string }).text);

  await advance(4999);
  expect(row).toHaveTextContent(words);
  expect(screen.queryByText('Thinking')).toBeNull();
  await advance(1);
  expect(within(row).getAllByTestId('chat-turn-progress-text')).toEqual(
    screen.getAllByTestId('chat-turn-progress-text'),
  );
  expect(row).toHaveTextContent(/^Thinking/);
});

it('keeps what the row has beside its words: an artifact’s Open, and why a denied call never ran', async () => {
  show([asked, work([report])], plain);
  await advance(5000);
  expect(screen.getByRole('button', { name: 'Open the artifact' })).toBeVisible();
  expect(screen.queryByTestId('chat-row-a-toggle')).toBeNull();

  show([asked, work([bash('refused', 'ls', { ...denied, result: '' })])], plain);
  await advance(5000);
  const trigger = screen.getByRole('button', { name: 'Thinking' });
  fireEvent.click(trigger);
  expect(within(screen.getByTestId('chat-row-refused')).getByText('Denied before it ran')).toBeVisible();
});

const settledGroup = /^Done: Ran 2 commands$/;
it.each<[string, ToolCallMessagePart[], RegExp, boolean]>([
  ['a group at later text', group, settledGroup, true],
  ['a group at the end of the turn', group, settledGroup, false],
  ['a single command at later text', group.slice(0, 1), /^Done: Ran ls/, true],
])('gives the row of %s back as the viewer left it', async (_what, calls, name, goesOn) => {
  useUiPrefs.setState({ finishedWork: 'open' });
  const turn = (last: object) => [asked, work([...calls.slice(0, -1), { ...calls[calls.length - 1]!, ...last }])];
  const view = show(turn(running), plain);
  const row = screen.getByTestId(/^chat-(step-group|row)-a$/);
  view.update(turn({}));
  const status = within(row).getAllByRole('status')[0]!;
  const height = /min-h-\S+/.exec(status.parentElement!.className)![0];
  expect(status).toBeEmptyDOMElement();
  await advance(5000);

  const trigger = within(row).getByRole('button', { name: 'Thinking' });
  // It is announced once, beside the trigger, and toggles from the keyboard.
  expect(status).toHaveTextContent('Thinking');
  expect(trigger).not.toContainElement(status);
  expect(screen.getByTestId('chat-turn-progress-text').closest('[data-slot=trace-line]')).toHaveClass(height);
  vi.useRealTimers();
  trigger.focus();
  for (const [key, open] of [
    ['{Enter}', 'true'],
    ['[Space]', 'false'],
    ['{Enter}', 'true'],
  ] as const) {
    await userEvent.keyboard(key);
    expect(trigger).toHaveAttribute('aria-expanded', open);
  }
  expect(row).toHaveTextContent('ls');

  vi.useFakeTimers();
  if (goesOn) view.update([...turn({}), work([text('Checking the result.')], 'later')]);
  else view.update(turn({}), { isRunning: false });
  expect(within(row).getByRole('button', { name })).toHaveAttribute('aria-expanded', 'true');
  expect(screen.queryByTestId('chat-turn-progress-text')).toBeNull();
  await advance(1000);
  expect(screen.queryByTestId('chat-turn-progress-text')?.textContent).toBe(goesOn ? 'Thinking' : undefined);
  expect(within(row).queryByText('Thinking')).toBeNull();
});

const issue = (id: string, over: object = {}) =>
  tool({ toolCallId: id, toolName: 'mcp__linear__get_issue', args: { id }, ...over });

it.each([
  [
    'a failure',
    [bash('c', 'git status'), bash('d', 'git diff', failed)],
    /Failed to run git diff/,
    '1 failed',
    'Ran 2 commands, 1 failed',
  ],
  [
    'a denial',
    [issue('c'), issue('d', denied)],
    /^Denied calling get_issue\s*on Linear/,
    '1 denied',
    'Called Linear 2 times, 1 denied',
  ],
])(
  'leads the last group of a running turn with its last call, %s, and sums it up once the turn ends',
  (_what, calls, last, receipt, summary) => {
    const messages = [asked, work([...group, text('The project is here.')], 'earlier'), work(calls)];
    const view = show(messages, plain);
    expect(screen.getByTestId('chat-step-group-a-toggle')).toHaveAccessibleName('Done: Ran 2 commands');
    expect(screen.getByTestId('chat-step-group-c-toggle')).toHaveAccessibleName(last);
    expect(screen.getByTestId('chat-step-group-c-receipt').textContent).toBe(receipt);
    view.update(messages, { isRunning: false });
    const record = screen.getByRole('button', { name: /Worked/ });
    if (record.getAttribute('aria-expanded') === 'false') fireEvent.click(record);
    expect(screen.getByTestId('chat-step-group-c-toggle')).toHaveAccessibleName(`Done: ${summary}`);
  },
);

it('starts the wait clock after thirty seconds of Thinking', async () => {
  show([asked, work(group)], plain);
  await advance(5000);
  await advance(29999);
  expect(screen.queryByText('30s')).toBeNull();
  await advance(1);
  expect(screen.getByText('30s')).toBeVisible();
});

it('goes on with the same wait when the chat comes back on screen', async () => {
  const chat = () => show([asked, work(group, 'left')], plain);
  const view = chat();
  await advance(5000);
  await advance(40_000);
  view.unmount();
  await advance(60_000);
  chat();
  await advance(5000);
  expect(screen.getByText('1m 45s')).toBeVisible();
});
