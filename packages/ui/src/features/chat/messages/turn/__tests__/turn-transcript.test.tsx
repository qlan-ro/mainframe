import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ThreadMessage } from '@assistant-ui/react';
import { useUiPrefs } from '@/store/ui-prefs';
import { ACTIVITY_JUMP_EVENT } from '@/features/session-panel/activity-source';
import {
  TurnFixture,
  assistant,
  bash,
  failed,
  plainList,
  prompt,
  running,
  stamp,
  stamps,
  system,
  text,
  tool,
  user,
} from './fixtures';

const { renderToolRow } = vi.hoisted(() => ({ renderToolRow: vi.fn() }));
vi.mock('../ToolRow', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../ToolRow')>();
  return {
    ...actual,
    ToolRow: (props: React.ComponentProps<typeof actual.ToolRow>) => {
      renderToolRow(props.part.toolCallId);
      return <actual.ToolRow {...props} />;
    },
  };
});

vi.mock('../../AssistantForkAction', () => ({ AssistantForkAction: () => null }));
vi.mock('@/lib/api/background-tasks', () => ({
  listBackgroundTasks: vi.fn().mockResolvedValue([]),
  readBackgroundTaskOutput: vi.fn().mockResolvedValue(''),
}));

const header = () =>
  screen.getByRole('button', {
    name: /^((Finished|Running|Stopped|Ended on an error|Still going): )?(Work(ed|ing)|Thinking|Writing)/,
  });
const isOpen = () => header().getAttribute('aria-expanded') === 'true';
const row = (id: string) => screen.queryByTestId(`chat-row-${id}`);

let roots = 0;
const root = () => `root-${++roots}`;
const show = (messages: ThreadMessage[], props: Partial<Parameters<typeof TurnFixture>[0]> = {}) => {
  const rootId = root();
  const view = render(<TurnFixture rootId={rootId} messages={messages} {...props} />);
  return {
    ...view,
    update: (next: ThreadMessage[], more: Partial<Parameters<typeof TurnFixture>[0]> = {}) =>
      view.rerender(<TurnFixture rootId={rootId} messages={next} {...props} {...more} />),
  };
};

beforeEach(() => useUiPrefs.setState({ finishedWork: 'fold' }));
afterEach(() => {
  document.getSelection()?.removeAllRanges();
  vi.clearAllMocks();
});

describe('the work row', () => {
  it('folds an ended turn under one row and keeps its answer', () => {
    show([
      prompt('Hi', 'user', { facts: { durationMs: 134_000 } }),
      assistant([bash('b', 'ls'), text('Looking'), tool(), text('All done')], 'a', {
        stamps: stamps('user', ['work', 'work', 'work', 'answer']),
      }),
    ]);
    expect(header()).toHaveAccessibleName('Worked for 2m 14s');
    expect(isOpen()).toBe(false);
    expect(row('b')).toBeNull();
    expect(screen.getByText('All done')).toBeVisible();
    expect(screen.queryByText('Looking')).toBeNull();
  });

  it('does not mount completed tool rows when replay first populates a folded transcript', () => {
    show([user('Hi'), assistant([bash('replayed', 'ls'), text('Done')])]);
    expect(renderToolRow).not.toHaveBeenCalledWith('replayed');
    expect(isOpen()).toBe(false);
    fireEvent.click(header());
    expect(row('replayed')).toBeVisible();
    expect(renderToolRow).toHaveBeenCalledWith('replayed');
  });

  it('opens on its rows, with the agent’s words between them', () => {
    show([user('Hi'), assistant([bash('b', 'ls'), text('Looking'), tool(), text('All done')])]);
    fireEvent.click(header());
    expect(row('b')).toBeVisible();
    expect(screen.getByText('Looking')).toBeVisible();
    expect(row('read-a')).toBeVisible();
    fireEvent.click(header());
    expect(row('b')).toBeNull();
  });

  it('has no record while the turn runs, only its steps, and folds them under one once it ends', async () => {
    const step = bash('b', 'ls');
    const view = show([user('Hi'), assistant([step], 'a', { running: true })]);
    expect(screen.queryByTestId(/^chat-work-header-/)).toBeNull();
    expect(row('b')).toBeVisible();
    view.update([user('Hi'), assistant([step, text('Done')], 'a')]);
    await waitFor(() => expect(isOpen()).toBe(false));
    expect(header()).toHaveAccessibleName('Worked');
    expect(header().closest('[data-work-state]')!.querySelector('.animate-spin')).toBeNull();
  });

  it.each([
    ['', 'hidden', 'a call runs (its row says so)', [bash('b', 'ls', running)]],
    ['', 'hidden', 'its calls are over, for the quiet gap’s first second', [bash('b', 'ls')]],
    ['', 'hidden', 'its text streams', [bash('b', 'ls'), text('So far')]],
  ] as const)('says “%s” (%s) at the bottom of the running turn while %s', (word, phase, _when, parts) => {
    show([user('Hi'), assistant([...parts], 'a', { running: true })], { isRunning: true, scroll: plainList() });
    const progress = screen.getByTestId('chat-turn-progress');
    expect(progress).toHaveAttribute('data-phase', phase);
    expect(progress).toHaveTextContent(word ? new RegExp(`^${word}$`) : /^$/);
    // The one sign the turn runs is last, after the turn's rows.
    const list = screen.getByTestId('chat-message-list');
    expect(list.lastElementChild).toBe(progress);
    expect(screen.queryByTestId(/^chat-work-header-/)).toBeNull();
  });

  it('stays open when the setting keeps finished work open', () => {
    useUiPrefs.setState({ finishedWork: 'open' });
    show([user('Hi'), assistant([bash('b', 'ls'), text('Done')])]);
    expect(isOpen()).toBe(true);
  });

  it('draws one row for a turn a compaction splits, and none for a plain reply', () => {
    show([
      prompt('Hi'),
      assistant([bash('one', 'ls')], 'a1', { stamps: stamps('user', ['work']) }),
      system('s', { isCompacted: true, turn: stamp('user', 'marker') }),
      assistant([bash('two', 'pwd'), text('Done')], 'a2', { stamps: stamps('user', ['work', 'answer']) }),
      prompt('Thanks', 'u2'),
      assistant([text('Welcome')], 'a3', { stamps: stamps('u2', ['answer']) }),
    ]);
    expect(screen.getAllByTestId(/^chat-work-header-/)).toHaveLength(1);
    fireEvent.click(header());
    expect(row('one')).toBeVisible();
    expect(row('two')).toBeVisible();
  });

  it.each([
    ['cancelled', 'Stopped', 'stopped'],
    ['failed', 'Ended on an error', 'error'],
    ['completed', 'Finished', 'finished'],
  ] as const)('says how a %s turn ended', (state, word, at) => {
    show([
      prompt('Hi', 'user', { facts: { end: at } }),
      assistant([bash('b', 'ls'), text('Done')], 'a', { presentation: { state } }),
    ]);
    expect(header()).toHaveAccessibleName(new RegExp(`^${word}:`));
    expect(header().closest('[data-work-state]')).toHaveAttribute('data-work-state', at);
  });

  it('claims no end nobody told of, and shows no check', () => {
    show([user('Hi'), assistant([bash('b', 'ls'), text('Done')], 'a', { presentation: { state: 'invalid' } })]);
    expect(header()).toHaveAccessibleName('Worked');
    expect(header().closest('[data-work-state]')).toHaveAttribute('data-work-state', 'neutral');
    expect(header().closest('[data-work-state]')!.querySelector('.lucide-check')).toBeNull();
    expect(isOpen()).toBe(false);
  });

  it('does not fold a turn that claims no end while a step’s outcome is unknown', () => {
    const lost = bash('b', 'ls', { result: undefined, providerMetadata: {} });
    const said = { presentation: { state: 'invalid' } } as const;
    show([user('Hi'), assistant([lost, text('Done')], 'a', said)]);
    expect([header().getAttribute('aria-label'), isOpen()]).toEqual(['Worked', true]);
  });
});

describe('what keeps a turn open', () => {
  const step = bash('b', 'ls');
  const live = [user('Hi'), assistant([step], 'a', { running: true })];
  const ended = [user('Hi'), assistant([step, text('Done')], 'a')];

  it('the viewer’s own choice', async () => {
    const view = show(live);
    view.update(ended);
    await waitFor(() => expect(isOpen()).toBe(false));
    fireEvent.click(header());
    view.update([...ended, user('More', 'u2'), assistant([text('Ok')], 'b')]);
    await act(async () => {});
    expect(screen.getByTestId('chat-row-b')).toBeVisible();
  });

  it('a row they opened, until they close it', async () => {
    const view = show(live);
    fireEvent.click(screen.getByTestId('chat-row-b-toggle'));
    view.update(ended);
    await act(async () => {});
    expect(isOpen()).toBe(true);
    fireEvent.click(screen.getByTestId('chat-row-b-toggle'));
    await waitFor(() => expect(isOpen()).toBe(false));
  });

  it('a selection inside it, until it clears', async () => {
    const view = show(live);
    const range = document.createRange();
    range.selectNodeContents(row('b')!);
    document.getSelection()!.addRange(range);
    fireEvent(document, new Event('selectionchange'));
    view.update(ended);
    await act(async () => {});
    expect(isOpen()).toBe(true);
    document.getSelection()!.removeAllRanges();
    fireEvent(document, new Event('selectionchange'));
    await waitFor(() => expect(isOpen()).toBe(false));
  });

  it('focus inside it', async () => {
    const view = show(live);
    act(() => screen.getByTestId('chat-row-b-toggle').focus());
    view.update(ended);
    await act(async () => {});
    expect(isOpen()).toBe(true);
  });
});

describe('streaming', () => {
  it('keeps the text node of a line that becomes a step', async () => {
    const view = show([user('Hi'), assistant([text('Let me check')], 'a', { running: true })]);
    const node = await screen.findByText('Let me check');
    view.update([user('Hi'), assistant([text('Let me check'), bash('b', 'ls', running)], 'a', { running: true })]);
    await waitFor(() => expect(node.closest('[data-work-turn]')).not.toBeNull());
    expect(screen.getByText('Let me check')).toBe(node);
  });

  it('shows a running step with its live verb', () => {
    show([user('Hi'), assistant([bash('b', 'cargo test', running)], 'a', { running: true })]);
    const step = within(row('b')!);
    expect(step.getByText('Running', { selector: 'span:not(.sr-only)' })).toBeVisible();
    expect(step.getByText('cargo test')).toBeVisible();
  });
});

describe('a manual choice', () => {
  it('outlives a step that turns out failed', async () => {
    const view = show([user('Hi'), assistant([bash('b', 'ls'), text('Done')])]);
    fireEvent.click(header());
    fireEvent.click(header());
    view.update([
      user('Hi'),
      assistant([bash('b', 'ls', failed), text('Done')], 'message', {
        stamps: [stamp('user', 'work', { outcome: 'failed' }), stamp('user', 'answer')],
      }),
    ]);
    await act(async () => {});
    expect(isOpen()).toBe(false);
    expect(header()).toHaveAccessibleName('Worked, 1 command failed');
    expect(screen.getByRole('button', { name: 'Show the failed step' })).toBeInTheDocument();
  });
});

describe('the path menu', () => {
  it('wraps a message once, and none wraps the error a turn ended on', () => {
    show([user('Hi'), assistant([bash('b', 'ls'), text('Done')])]);
    expect(screen.getAllByTestId('chat-message-menu-trigger')).toHaveLength(1);
  });
  it('is not on an error', () => {
    show([user('Hi'), assistant([text('Boom')], 'e', { custom: { errorText: 'Provider disconnected' } })]);
    expect(screen.getByTestId('chat-error-block')).toHaveTextContent('Provider disconnected');
    expect(screen.queryByTestId('chat-message-menu-trigger')).toBeNull();
  });
});

describe('copying a reply', () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  beforeEach(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } }));
  const lastCopy = () => {
    const buttons = screen.getAllByTestId('chat-message-copy');
    return buttons[buttons.length - 1]!;
  };
  const copyReply = async () => {
    fireEvent.click(lastCopy());
    await waitFor(() => expect(writeText).toHaveBeenCalled());
    return writeText.mock.lastCall![0] as string;
  };

  it('takes the whole answer when it spans messages', async () => {
    show([
      prompt('Hi'),
      assistant([bash('b', 'ls'), text('First 🛠️ half.')], 'a1', { stamps: stamps('user', ['work', 'answer']) }),
      system('s', { isCompacted: true, turn: stamp('user', 'marker') }),
      assistant([text('Second half é.')], 'a2', { stamps: stamps('user', ['answer']) }),
    ]);
    expect(await copyReply()).toBe('First 🛠️ half.\n\nSecond half é.');
    await waitFor(() => expect(lastCopy()).toHaveAttribute('data-copied', 'true'));
  });

  it('leaves out the lines between steps', async () => {
    show([
      prompt('Hi'),
      assistant([text('Looking'), bash('b', 'ls'), text('Done')], 'a1', {
        stamps: stamps('user', ['work', 'work', 'answer']),
      }),
    ]);
    expect(await copyReply()).toBe('Done');
  });

  it('takes the viewer’s own message as it is', async () => {
    show([user('Hi there'), assistant([text('Done')])]);
    fireEvent.click(screen.getAllByTestId('chat-message-copy')[0]!);
    await waitFor(() => expect(writeText).toHaveBeenLastCalledWith('Hi there'));
  });

  it('is not offered while the turn runs', () => {
    show([user('Hi'), assistant([text('Wor')], 'a', { running: true })]);
    expect(screen.getAllByTestId('chat-message-copy')).toHaveLength(1);
  });
});

describe('failures', () => {
  it('open by themselves in an artifact’s row', () => {
    const publish = tool({
      toolCallId: 'art',
      toolName: 'Artifact',
      args: { title: 'Plan' },
      ...failed,
      result: 'Denied',
    });
    show([user('Hi'), assistant([publish, text('Hm')])]);
    fireEvent.click(header());
    expect(screen.getByTestId('artifact-card-result')).toHaveTextContent('Denied');
  });

  it('counts an unresolved failure in the header and opens the turn on it', async () => {
    show([
      prompt('Hi'),
      assistant([bash('bad', 'vitest', failed), text('Hm')], 'message', {
        stamps: [stamp('user', 'work', { outcome: 'failed' }), stamp('user', 'answer')],
      }),
    ]);
    // The record names the failure in the fail tone (Trace's Whole Turn); beside it, a press opens the turn on it.
    expect(header()).toHaveAccessibleName('Worked, 1 command failed');
    expect(header().querySelector('[data-slot="trace-line"]')).toHaveAttribute('data-status', 'error');
    const count = screen.getByRole('button', { name: 'Show the failed step' });
    expect(count.parentElement).toHaveAttribute('data-retried', 'false');
    fireEvent.click(count);
    await waitFor(() => expect(isOpen()).toBe(true));
    // The last step failed, so its output is already visible.
    expect(await screen.findByTestId('chat-bash-output')).toHaveTextContent('boom');
    await waitFor(() => expect(screen.getByTestId('chat-row-bad-toggle')).toHaveFocus());
  });

  it('reads a retried failure in grey and leaves its row closed', async () => {
    show([
      prompt('Hi'),
      assistant([bash('bad', 'vitest', failed), bash('good', 'vitest'), text('ok')], 'message', {
        stamps: [stamp('user', 'work', { outcome: 'retried' }), stamp('user', 'work'), stamp('user', 'answer')],
      }),
    ]);
    expect(header()).toHaveAccessibleName('Worked, 1 failed, retried');
    expect(header().querySelector('[data-slot="trace-line"]')).not.toHaveAttribute('data-status');
    expect(screen.getByRole('button', { name: 'Show the step' }).parentElement).toHaveAttribute('data-retried', 'true');
    fireEvent.click(header());
    // The failed call is a step of its run: the run's row counts it and stays closed.
    expect(screen.getByTestId('chat-step-group-bad')).toHaveAttribute('data-state', 'closed');
    expect(screen.getByTestId('chat-step-group-bad-toggle')).toHaveAccessibleName(/, 1 failed$/);
    fireEvent.click(screen.getByTestId('chat-step-group-bad-toggle'));
    expect(screen.getByTestId('chat-row-bad-toggle')).toHaveAttribute('aria-expanded', 'false');
  });

  it('opens the run a failed step is in when its count is clicked', async () => {
    show([
      prompt('Hi'),
      assistant([bash('bad', 'vitest', failed), bash('good', 'ls'), bash('more', 'pwd'), text('Hm')], 'message', {
        stamps: [stamp('user', 'work', { outcome: 'failed' }), ...stamps('user', ['work', 'work', 'answer'])],
      }),
    ]);
    expect(screen.queryByTestId('chat-row-bad-toggle')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show the failed step' }));
    await waitFor(() => expect(screen.getByTestId('chat-row-bad-toggle')).toHaveFocus());
    expect(screen.getByTestId('chat-step-group-bad')).toHaveAttribute('data-state', 'open');
  });
});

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
    // Its own words, not a description: never a step's label repeated.
    expect(screen.getByRole('button', { name: 'Running pnpm lint' })).toBeVisible();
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

describe('footers and times', () => {
  it('gives each message one footer with its time, and the turn only one', () => {
    show([
      user('Hi'),
      assistant([bash('b', 'ls')], 'a1'),
      system('s', { isCompacted: true }),
      assistant([text('Done')], 'a2'),
    ]);
    expect(screen.getAllByTestId('chat-message-footer')).toHaveLength(2);
    expect(screen.getAllByTestId('chat-message-timestamp')).toHaveLength(2);
  });

  it('marks the time where the conversation starts', () => {
    show([user('Hi'), assistant([text('Hello')])]);
    expect(screen.getAllByTestId('chat-time-marker')).toHaveLength(1);
  });
});
