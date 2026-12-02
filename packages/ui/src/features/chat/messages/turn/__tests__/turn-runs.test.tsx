/** Runs of calls folding into one row, a picture between steps, and the jump contract. */
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ACTIVITY_JUMP_EVENT } from '@/features/session-panel/activity-source';
import { useUiPrefs } from '@/store/ui-prefs';
import { assistant, bash, prompt, running, stamps, text, tool, user } from './fixtures';
import { header, row, show } from './transcript-harness';

vi.mock('../../AssistantForkAction', () => ({ AssistantForkAction: () => null }));
vi.mock('@/lib/api/background-tasks', () => ({
  listBackgroundTasks: vi.fn().mockResolvedValue([]),
  readBackgroundTaskOutput: vi.fn().mockResolvedValue(''),
}));

beforeEach(() => useUiPrefs.setState({ finishedWork: 'fold' }));
afterEach(() => vi.clearAllMocks());

it('draws a picture made between steps as a row', () => {
  const picture = { type: 'image', image: 'data:image/png;base64,AA' } as const;
  show([user('Hi'), assistant([bash('b', 'ls'), picture, tool(), text('Done')], 'pic')]);
  fireEvent.click(header());
  expect(screen.getByTestId('chat-image-pic-1')).toHaveTextContent('Generated image');
});

describe('runs of calls', () => {
  const read = (n: number) => tool({ toolCallId: `r${n}`, args: { file_path: `/src/${n}.ts` } });
  it('folds reads and searches in a row into one row, naming their calls', () => {
    show([
      user('Hi'),
      assistant([read(1), read(2), tool({ toolCallId: 'g', toolName: 'Grep', args: { pattern: 'x' } }), text('ok')]),
    ]);
    fireEvent.click(header());
    const group = screen.getByTestId('chat-step-group-r1');
    expect(group).toHaveAttribute('data-activity-group', 'r1 r2 g');
    expect(screen.getByTestId('chat-step-group-r1-toggle')).toHaveAccessibleName(
      'Done: Read 2 files, searched 1 pattern',
    );
    expect(group).not.toHaveTextContent(/steps/);
    expect(row('r1')).toBeNull();
    fireEvent.click(screen.getByTestId('chat-step-group-r1-toggle'));
    expect(row('r1')).toBeVisible();
  });

  it('folds calls of any kind in a row, and says what they did', () => {
    show([user('Hi'), assistant([read(1), bash('b', 'pnpm test'), text('ok')])]);
    fireEvent.click(header());
    expect(screen.getByRole('button', { name: 'Done: Read 1 file, ran 1 command' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    expect(row('r1')).toBeNull();
    expect(row('b')).toBeNull();
  });

  it('folds the calls of a turn that still works as they come, and says what the latest one does', () => {
    const turn = (calls: Parameters<typeof assistant>[0], live = true) => [
      user('Hi'),
      assistant(calls, 'a', live ? { running: true } : undefined),
    ];
    const described = { args: { command: 'pnpm lint', description: 'Check the code style' } };
    const view = show(turn([bash('b1', 'pnpm build', running)]), { isRunning: true });
    expect(row('b1')).toBeVisible();
    view.update(turn([bash('b1', 'pnpm build'), bash('b2', 'pnpm test', running)]), { isRunning: true });
    const group = screen.getByTestId('chat-step-group-b1');
    // A call joins the run at once and the row is live: the running call's present tense and its target.
    expect(screen.getByRole('button', { name: 'Running pnpm test' })).toHaveAttribute('aria-expanded', 'false');
    expect(group).not.toHaveTextContent(/steps/);
    expect(group.querySelector('[data-slot="trace-line"]')).toHaveAttribute('data-status', 'running');
    expect(row('b1')).toBeNull();
    expect(row('b2')).toBeNull();
    const three = [bash('b1', 'pnpm build'), bash('b2', 'pnpm test'), bash('b3', 'pnpm lint', described)];
    view.update(turn([...three.slice(0, 2), bash('b3', 'pnpm lint', { ...described, ...running })]), {
      isRunning: true,
    });
    expect(screen.getByTestId('chat-step-group-b1')).toBe(group);
    const describedGroup = screen.getByRole('button', { name: 'Running: Check the code style' });
    expect(describedGroup).toBeVisible();
    expect(describedGroup.querySelector('[data-slot="trace-title"]')).toHaveTextContent(/^Check the code style$/);
    // Its call is over and nothing else runs yet: the row settles to what they did.
    view.update(turn(three), { isRunning: true });
    expect(screen.getByRole('button', { name: 'Done: Ran 3 commands' })).toBeVisible();
    // A new call joins the settled run and makes it live again, in the same row.
    const reading = tool({ toolCallId: 'r', args: { file_path: '/src/main.ts' }, ...running });
    view.update(turn([...three, reading]), { isRunning: true });
    expect(screen.getByRole('button', { name: /^Running: Reading .*main\.ts$/ })).toBeVisible();
    // Text follows the run: the call is over, so it settles to what they all did, sweeping no more.
    view.update(turn([...three, text('All green.')]), { isRunning: true });
    expect(screen.getByRole('button', { name: 'Done: Ran 3 commands' })).toBeVisible();
    expect(group.querySelector('[data-slot="trace-line"]')).not.toHaveAttribute('data-status');
  });

  /** The plain list, folding a running turn's calls as they come. */
  const plain = {
    owned: true,
    viewportElement: { current: null },
    isFollowing: () => true,
    beginInteraction: () => () => undefined,
  };
  const twoMessages = [
    user('Hi'),
    assistant([read(1)], 'a1'),
    assistant([bash('b', 'pnpm test', running)], 'a2', { running: true }),
  ];

  it('carries a run across the messages of a turn: a call in the next message joins the row', () => {
    useUiPrefs.setState({ showRunningSteps: false });
    const props = { isRunning: true, scroll: plain };
    const view = show([user('Hi'), assistant([read(1)], 'a1', { running: true })], props);
    expect(row('r1')).toBeVisible();
    // The next call arrives as a message of its own, with nothing between the two.
    view.update(twoMessages, props);
    const group = screen.getByTestId('chat-step-group-r1');
    expect(screen.getByTestId('chat-step-group-r1-toggle')).toHaveAccessibleName('Running pnpm test');
    expect(group).toHaveAttribute('data-activity-group', 'r1 b');
    expect(row('r1')).toBeNull();
    expect(row('b')).toBeNull();
    // The second message draws nothing of its own, and the row is the first message's.
    const [first, second] = screen.getAllByTestId('chat-assistant-message');
    expect(first).toContainElement(group);
    expect(within(second!).getByTestId('chat-message-menu-trigger')).toBeEmptyDOMElement();
  });

  it('keeps a run inside its message on the virtualized list, which mounts a call’s own message for a jump', () => {
    show(twoMessages, { isRunning: true });
    expect(row('r1')).toBeVisible();
    expect(row('b')).toBeVisible();
    expect(screen.queryByTestId('chat-step-group-r1')).toBeNull();
  });

  it('ends a run at what is drawn between two messages: prose, or a message steered into the turn', () => {
    show(
      [
        user('Hi'),
        assistant([read(1), text('Now the tests.')], 'a1'),
        assistant([bash('b', 'pnpm test'), text('ok')], 'a2'),
      ],
      { scroll: plain },
    );
    fireEvent.click(header());
    expect(row('r1')).toBeVisible();
    expect(row('b')).toBeVisible();
    cleanup();

    show(
      [
        prompt('Hi'),
        assistant([read(1)], 'a1', { stamps: stamps('user', ['work']) }),
        prompt('Also lint', 'steer', { turn: 'user', part: 1 }, { steered: true }),
        assistant([bash('b', 'pnpm test'), text('ok')], 'a2', {
          stamps: stamps('user', ['work', 'answer'], { part: 1 }),
        }),
      ],
      { scroll: plain },
    );
    fireEvent.click(header());
    expect(row('r1')).toBeVisible();
    expect(row('b')).toBeVisible();
    expect(screen.queryByTestId('chat-step-group-r1')).toBeNull();
  });

  it('starts a new run after the text between calls, and leaves a call by itself as a row', () => {
    show([user('Hi'), assistant([read(1), read(2), text('Now the tests.'), bash('b', 'pnpm test'), text('ok')])]);
    fireEvent.click(header());
    expect(screen.getByTestId('chat-step-group-r1-toggle')).toHaveAccessibleName('Done: Read 2 files');
    expect(row('b')).toBeVisible();
  });
});

describe('the jump contract', () => {
  it('opens the turn its call is in and carries the call id on the row', async () => {
    show([user('Hi'), assistant([bash('b', 'ls'), text('Done')], 'a')]);
    act(() => {
      window.dispatchEvent(
        new CustomEvent(ACTIVITY_JUMP_EVENT, {
          detail: { chatId: undefined, source: { messageId: 'a', toolCallId: 'b' } },
        }),
      );
    });
    await waitFor(() => expect(row('b')).toBeVisible());
    expect(row('b')).toHaveAttribute('data-activity-id', 'b');
    expect(row('b')!.querySelector('[aria-expanded]')).toBe(screen.getByTestId('chat-row-b-toggle'));
  });
});
