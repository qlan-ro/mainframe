/** The transcript's message chrome: the path menu, copying a reply, footers and times. */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useUiPrefs } from '@/store/ui-prefs';
import { assistant, bash, failed, plainList, prompt, running, stamp, stamps, system, text, user } from './fixtures';
import { show } from './transcript-harness';

vi.mock('../../AssistantForkAction', () => ({ AssistantForkAction: () => null }));
vi.mock('@/lib/api/background-tasks', () => ({
  listBackgroundTasks: vi.fn().mockResolvedValue([]),
  readBackgroundTaskOutput: vi.fn().mockResolvedValue(''),
}));

beforeEach(() => useUiPrefs.setState({ finishedWork: 'fold', showRunningSteps: false }));
afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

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

  it.each(['plain', 'virtual'])('hides the assistant clock while the %s list shows Thinking', async (list) => {
    vi.useFakeTimers();
    const progressId = list === 'plain' ? 'chat-turn-progress' : 'chat-turn-status';
    const parts = [text('Checking the project.'), bash('a', 'ls'), bash('b', 'git status')];
    const messages = (running: boolean) => [
      prompt('Check the project'),
      assistant(parts, 'a', { running, stamps: stamps('user', ['work', 'work', 'work']) }),
    ];
    const view = show(messages(true), { isRunning: true, scroll: list === 'plain' ? plainList() : undefined });
    const reply = () => within(screen.getByTestId('chat-assistant-message'));
    const group = reply().getByRole('button', { name: /Ran 2 commands/ });
    await advance(list === 'plain' ? 5000 : 1000);
    const thinking = screen.getByText('Thinking');
    if (list === 'virtual') {
      expect(group.compareDocumentPosition(thinking) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(group).not.toContainElement(thinking);
    }
    expect(reply().queryByTestId('chat-message-timestamp')).toBeNull();

    view.update(messages(false), { isRunning: false });
    expect(screen.queryByTestId(progressId)).toBeNull();
    expect(reply().getAllByTestId('chat-message-timestamp')).toHaveLength(1);
  });
});

describe('the retained command group', () => {
  it.each(['later text', 'turn settlement'])('restores the retained command summary on %s', async (exit) => {
    vi.useFakeTimers();
    useUiPrefs.setState({ finishedWork: 'open' });
    const messages = (active: boolean, live = true) => [
      prompt('Check the project'),
      assistant([bash('a', 'ls'), bash('b', 'git status', active ? running : {})], 'a', {
        running: live,
        stamps: stamps('user', ['work', 'work']),
      }),
    ];
    const view = show(messages(true), { isRunning: true, scroll: plainList() });
    const row = screen.getByRole('button', { name: /Running git status/ }).closest('[data-work-turn]')!;
    view.update(messages(false));
    const trigger = within(row as HTMLElement).getByRole('button', { name: /Ran 2 commands/ });
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('chat-step-group-a-body')).toBeVisible();

    await advance(4999);
    expect(screen.queryByText('Thinking')).toBeNull();
    await advance(1);
    const thinking = screen.getByText('Thinking');
    expectShimmerLine(thinking.closest('[data-slot=trace-line]')!);
    expect(row).toContainElement(thinking);
    expect(thinking.closest('button')).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('chat-step-group-a-body')).toBeVisible();

    if (exit === 'later text') {
      view.update([
        ...messages(false),
        assistant([text('Checking the result.')], 'commentary', {
          stamps: stamps('user', ['work']),
        }),
      ]);
      await advance(999);
      expect(screen.queryByText('Thinking')).toBeNull();
      await advance(1);
      expect(screen.getByTestId('chat-turn-progress-text')).toHaveTextContent('Thinking');
      expect(screen.queryByRole('button', { name: 'Thinking' })).toBeNull();
      expect(row).not.toContainElement(screen.getByText('Thinking'));
    } else {
      view.update(messages(false, false), { isRunning: false });
      expect(screen.queryByTestId('chat-turn-progress')).toBeNull();
      const reply = within(screen.getByTestId('chat-assistant-message'));
      expect(reply.getByTestId('chat-message-timestamp')).toBeVisible();
    }
    expect(screen.getByRole('button', { name: /Ran 2 commands/ })).toHaveAttribute('aria-expanded', 'true');
  });

  it.each([false, true])('takes over a settled group on mount (split messages: %s)', async (split) => {
    vi.useFakeTimers();
    const commands = [bash('a', 'ls'), bash('b', 'pwd')];
    const messages = [
      prompt('Check the project'),
      ...(split
        ? [
            assistant([text('Checking the project.')], 'commentary', {
              stamps: stamps('user', ['work']),
            }),
          ]
        : []),
      assistant(commands, 'commands', { stamps: stamps('user', ['work', 'work']) }),
    ];
    const view = show(messages, { isRunning: true, scroll: plainList() });
    const row = screen.getByRole('button', { name: /Ran 2 commands/ });
    const work = row.closest('[data-work-turn]');
    await advance(4999);
    expect(screen.queryByText('Thinking')).toBeNull();
    await advance(1);
    expect(screen.getAllByText('Thinking')).toHaveLength(1);
    expect(row).toHaveAccessibleName('Thinking');
    expect(screen.getByText('Thinking').closest('[data-work-turn]')).toBe(work);
    const trigger = screen.getByRole('button', { name: 'Thinking' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('chat-step-group-a-body')).toHaveTextContent('pwd');
    view.update([
      ...messages,
      assistant([text('Checking the result.')], 'commentary', { stamps: stamps('user', ['work']) }),
    ]);
    expect(screen.getByRole('button', { name: /Ran 2 commands/ })).toHaveAttribute('aria-expanded', 'true');
  });

  it('takes over when settled commands arrive in an already mounted live turn', async () => {
    vi.useFakeTimers();
    const messages = [
      prompt('Check the project'),
      assistant([text('Checking the project.')], 'commentary', { stamps: stamps('user', ['work']) }),
    ];
    const view = show(messages, { isRunning: true, scroll: plainList() });
    expect(screen.queryByRole('button', { name: /Ran 2 commands/ })).toBeNull();

    view.update([
      ...messages,
      assistant([bash('a', 'ls'), bash('b', 'pwd')], 'commands', { stamps: stamps('user', ['work', 'work']) }),
    ]);
    const row = screen.getByRole('button', { name: /Ran 2 commands/ });
    const work = row.closest('[data-work-turn]');
    await advance(4999);
    expect(screen.queryByText('Thinking')).toBeNull();
    await advance(1);
    expect(screen.getAllByText('Thinking')).toHaveLength(1);
    expect(screen.getByText('Thinking').closest('[data-work-turn]')).toBe(work);
    expect(row).toHaveAccessibleName('Thinking');
    expect(screen.getAllByTestId('chat-turn-progress')).toHaveLength(1);
  });

  it('marks the time where the conversation starts', () => {
    show([user('Hi'), assistant([text('Hello')])]);
    expect(screen.getAllByTestId('chat-time-marker')).toHaveLength(1);
  });
});

it('waits one second after commentary text', async () => {
  vi.useFakeTimers();
  const messages = [prompt('Check the project'), assistant([text('Checking the project.')])];
  show(messages, { isRunning: true, scroll: plainList() });
  await advance(999);
  expect(screen.queryByText('Thinking')).toBeNull();
  await advance(1);
  expect(screen.getByText('Thinking')).toBeVisible();
});

it('keeps the failed step mounted and open when the finished record folds', () => {
  show(
    [
      prompt('Check the project'),
      assistant([bash('failed', 'pnpm lint', failed), text('Lint failed.')], 'a', {
        stamps: [stamp('user', 'work', { outcome: 'failed' }), stamp('user', 'answer')],
      }),
    ],
    { scroll: plainList() },
  );
  const summary = screen.getByRole('button', { name: /^Worked$/ });
  expect(summary.querySelector('[data-slot=trace-line]')).not.toHaveAttribute('data-status', 'error');
  fireEvent.click(summary);
  const step = screen.getByTestId('chat-row-failed-toggle');
  expect(step).toHaveTextContent('Failed to run pnpm lint');
  if (step.getAttribute('aria-expanded') === 'false') fireEvent.click(step);
  expect(step).toHaveAttribute('aria-expanded', 'true');
  fireEvent.click(summary);
  expect(step).toBeInTheDocument();
  expect(step).not.toBeVisible();
  fireEvent.click(summary);
  expect(step).toBeVisible();
  expect(step).toHaveAttribute('aria-expanded', 'true');
});

function expectShimmerLine(line: Element) {
  expect(line).toHaveAttribute('data-status', 'running');
  expect(line.className).toContain('data-[status=running]:*:data-[slot=trace-title]:shimmer');
  expect(line.querySelector('[data-slot=trace-title]')).toHaveClass('motion-reduce:shimmer-none');
  expect(line.querySelector('.animate-spin, .lucide-loader-circle, .lucide-loader-2')).toBeNull();
}

it('shimmers the running command title without a spinner', () => {
  show(
    [
      prompt('Check the project'),
      assistant([bash('active', 'pnpm lint', running)], 'a', {
        running: true,
        stamps: stamps('user', ['work']),
      }),
    ],
    { isRunning: true, scroll: plainList() },
  );
  expectShimmerLine(screen.getByTestId('chat-row-active-toggle').querySelector('[data-slot=trace-line]')!);
});

it('keeps the finished record neutral after a successful retry', () => {
  show(
    [
      prompt('Check the project'),
      assistant([bash('failed', 'pnpm lint', failed), bash('retry', 'pnpm lint'), text('Lint passed.')], 'a', {
        stamps: [stamp('user', 'work', { outcome: 'retried' }), stamp('user', 'work'), stamp('user', 'answer')],
      }),
    ],
    { scroll: plainList() },
  );
  const summary = screen.getByRole('button', { name: /^Worked$/ });
  expect(summary.querySelector('[data-slot=trace-line]')).not.toHaveAttribute('data-status', 'error');
});
