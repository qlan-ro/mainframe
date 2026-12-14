/** Runs of calls folding into one row, a picture between steps, and the jump contract. */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { ThreadMessage } from '@assistant-ui/react';
import { ACTIVITY_JUMP_EVENT } from '@/features/session-panel/activity-source';
import { useUiPrefs } from '@/store/ui-prefs';
import { assistant, bash, plainList, prompt, running, stamps, text, tool, user } from './fixtures';
import { header, row, show } from './transcript-harness';

vi.mock('../../AssistantForkAction', () => ({ AssistantForkAction: () => null }));
vi.mock('@/lib/api/background-tasks', () => ({
  listBackgroundTasks: vi.fn().mockResolvedValue([]),
  readBackgroundTaskOutput: vi.fn().mockResolvedValue(''),
}));

beforeEach(() => useUiPrefs.setState({ finishedWork: 'fold', showRunningSteps: true }));

const read = (id: string) => tool({ toolCallId: id, args: { file_path: `/src/${id}.ts` } });

it('folds the calls in a row into one row that names them, ended by text or a picture, and keeps a call by itself', () => {
  const picture = { type: 'image', image: 'data:image/png;base64,AA' } as const;
  const search = tool({ toolCallId: 'g', toolName: 'Grep', args: { pattern: 'x' } });
  const parts = [read('r1'), read('r2'), search, text('Now the tests.'), bash('b', 'pnpm test'), picture, read('r3')];
  show([user('Hi'), assistant([...parts, text('ok')], 'a')]);
  fireEvent.click(header());
  expect(screen.getByTestId('chat-step-group-r1')).toHaveAttribute('data-activity-group', 'r1 r2 g');
  const toggle = screen.getByTestId('chat-step-group-r1-toggle');
  expect(toggle).toHaveAccessibleName('Done: Read 2 files, searched 1 pattern');
  expect(row('r1')).toBeNull();
  fireEvent.click(toggle);
  expect(row('r1')).toBeVisible();
  expect(row('b')).toBeVisible();
  expect(screen.getByTestId('chat-image-a-5')).toHaveTextContent('Generated image');
  expect(row('r3')).toBeVisible();
});

it('folds the calls of a turn that still works as they come, and says what the latest one does', () => {
  const lint = (over: object = {}) =>
    bash('b3', 'pnpm lint', { args: { command: 'pnpm lint', description: 'Check the code style' }, ...over });
  const two = [bash('b1', 'pnpm build'), bash('b2', 'pnpm test')];
  const turn = (...calls: Parameters<typeof assistant>[0]) => [user('Hi'), assistant(calls, 'a', { running: true })];
  const view = show(turn(bash('b1', 'pnpm build', running)));
  expect(row('b1')).toHaveTextContent('Running pnpm build');

  // A call joins the run at once and the row is live: the running call's present tense and its target.
  view.update(turn(two[0]!, bash('b2', 'pnpm test', running)));
  const group = screen.getByTestId('chat-step-group-b1');
  expect(row('b1')).toBeNull();
  const reading = tool({ toolCallId: 'r', args: { file_path: '/src/main.ts' }, ...running });
  for (const [calls, name, status] of [
    [[two[0]!, bash('b2', 'pnpm test', running)], 'Running pnpm test', 'running'],
    [[...two, lint(running)], 'Running: Check the code style', 'running'],
    // Its call is over and nothing else runs yet: the row settles to what they did.
    [[...two, lint()], 'Done: Ran 3 commands', null],
    [[...two, lint(), reading], /^Running: Reading .*main\.ts$/, 'running'],
    [[...two, lint(), text('All green.')], 'Done: Ran 3 commands', null],
  ] as const) {
    view.update(turn(...calls));
    expect(within(group).getByRole('button', { name })).toHaveAttribute('aria-expanded', 'false');
    expect(group.querySelector('[data-slot="trace-line"]')!.getAttribute('data-status')).toBe(status);
  }
  expect(screen.getByTestId('chat-step-group-b1')).toBe(group);
});

it('carries a run across the messages of a turn on the plain list, and keeps it inside its message on the other', () => {
  useUiPrefs.setState({ showRunningSteps: false });
  const plain = { isRunning: true, scroll: plainList() };
  const messages = [
    user('Hi'),
    assistant([read('r1')], 'a1'),
    assistant([bash('b', 'pnpm test', running)], 'a2', { running: true }),
  ];
  const view = show(messages.slice(0, 2), plain);
  expect(row('r1')).toBeVisible();
  // The next call arrives as a message of its own, with nothing between the two.
  view.update(messages);
  const group = screen.getByTestId('chat-step-group-r1');
  expect(screen.getByTestId('chat-step-group-r1-toggle')).toHaveAccessibleName('Running pnpm test');
  expect(group).toHaveAttribute('data-activity-group', 'r1 b');
  expect([row('r1'), row('b')]).toEqual([null, null]);
  // The second message draws nothing of its own, and the row is the first message's.
  const [first, second] = screen.getAllByTestId('chat-assistant-message');
  expect(first).toContainElement(group);
  expect(within(second!).getByTestId('chat-message-menu-trigger')).toBeEmptyDOMElement();

  // The virtualized list mounts a call's own message for a jump.
  view.update(messages, { scroll: undefined });
  expect(screen.queryByTestId('chat-step-group-r1')).toBeNull();
  expect(row('r1')).toBeVisible();
  expect(row('b')).toBeVisible();
});

it('folds a running turn on the plain list into one row by default, opens it on demand, and lists each step when chosen', () => {
  useUiPrefs.setState({ showRunningSteps: useUiPrefs.getInitialState().showRunningSteps });
  const calls = [read('r1'), read('r2'), bash('b', 'pnpm test', running)];
  show([user('Hi'), assistant(calls, 'a', { running: true })], { isRunning: true, scroll: plainList() });
  const toggle = screen.getByTestId('chat-step-group-r1-toggle');
  expect(toggle).toHaveAccessibleName('Running pnpm test');
  expect([row('r1'), row('b')]).toEqual([null, null]);
  fireEvent.click(toggle);
  expect(row('r1')).toBeVisible();
  expect(row('b')).toBeVisible();

  act(() => useUiPrefs.setState({ showRunningSteps: true }));
  expect(screen.queryByTestId('chat-step-group-r1')).toBeNull();
  for (const id of ['r1', 'r2', 'b']) expect(row(id)).toBeVisible();
});

const last = [bash('b', 'pnpm test'), text('ok')];
it.each<[string, ThreadMessage[]]>([
  ['prose', [user('Hi'), assistant([read('r1'), text('Now the tests.')], 'a1'), assistant(last, 'a2')]],
  [
    'a message steered into the turn',
    [
      prompt('Hi'),
      assistant([read('r1')], 'a1', { stamps: stamps('user', ['work']) }),
      prompt('Also lint', 'steer', { turn: 'user', part: 1 }, { steered: true }),
      assistant(last, 'a2', { stamps: stamps('user', ['work', 'answer'], { part: 1 }) }),
    ],
  ],
])('ends a run at %s drawn between two messages', (_what, messages) => {
  show(messages, { scroll: plainList() });
  fireEvent.click(header());
  expect(row('r1')).toBeVisible();
  expect(row('b')).toBeVisible();
});

it('opens the turn a jump lands in, and carries the call id on its row', async () => {
  show([user('Hi'), assistant([bash('b', 'ls'), text('Done')], 'a')]);
  const detail = { chatId: undefined, source: { messageId: 'a', toolCallId: 'b' } };
  act(() => void window.dispatchEvent(new CustomEvent(ACTIVITY_JUMP_EVENT, { detail })));
  await waitFor(() => expect(row('b')).toBeVisible());
  expect(row('b')).toHaveAttribute('data-activity-id', 'b');
  expect(row('b')!.querySelector('[aria-expanded]')).toBe(screen.getByTestId('chat-row-b-toggle'));
});
