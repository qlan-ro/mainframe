import { act, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useUiPrefs } from '@/store/ui-prefs';
import { assistant, bash, plainList, prompt, running, stamps, text } from './fixtures';
import { show } from './transcript-harness';

vi.mock('../../AssistantForkAction', () => ({ AssistantForkAction: () => null }));

afterEach(() => vi.useRealTimers());

const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const tools = [bash('list', 'ls'), bash('status', 'git status')];
const start = () => {
  vi.useFakeTimers();
  useUiPrefs.setState({ finishedWork: 'fold', showRunningSteps: false });
  return { isRunning: true, scroll: plainList() };
};

it('uses the settled Claude tool group while trailing reasoning has no visible content', async () => {
  show(
    [
      prompt('Check the project'),
      assistant(tools, 'tools', { stamps: stamps('user', ['work', 'work']) }),
      assistant([{ type: 'reasoning', text: '' }], 'thought', { running: true, stamps: stamps('user', ['work']) }),
    ],
    start(),
  );
  await advance(1000);
  expect.soft(screen.queryByTestId('chat-turn-progress-text')).toBeNull();
  await advance(4000);
  expect(screen.getByRole('button', { name: 'Thinking' })).toContainElement(
    screen.getByTestId('chat-turn-progress-text'),
  );
});

it.each([
  ['delivered', { steered: true }],
  ['queued', { queued: true, steered: true }],
] as const)('places Thinking after a %s steering message with an image', (_state, flags) => {
  const steer = prompt('Check this too', 'steer', { turn: 'user', part: 1 }, flags);
  const image = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
  show(
    [prompt('Check the project'), { ...steer, content: [{ type: 'image', image }, text('Check this too')] }],
    start(),
  );
  const bubble = screen.getByText('Check this too').closest('[data-tr-message]')!;
  expect(bubble.querySelector('img')).toBeVisible();
  expect(bubble.compareDocumentPosition(screen.getByTestId('chat-turn-progress'))).toEqual(
    Node.DOCUMENT_POSITION_FOLLOWING,
  );
});

it('renders the next tool group directly after a steered message', () => {
  const steer = prompt('Check this too', 'steer', { turn: 'user', part: 1 }, { queued: true, steered: true });
  show(
    [prompt('Check the project'), steer, assistant(tools, 'tools', { stamps: stamps('user', ['work', 'work']) })],
    start(),
  );
  const group = screen.getByTestId('chat-step-group-list');
  const message = screen.getByText('Check this too').closest('[data-tr-message]');
  expect(group.closest('[data-message-id="tools"]')?.previousElementSibling).toBe(message);
});

it('puts the live line directly below Codex prose without an extra padded row', async () => {
  show(
    [
      prompt('Check the project'),
      assistant([...tools, text('The project is clean.')], 'reply', {
        stamps: stamps('user', ['work', 'work', 'work']),
      }),
    ],
    start(),
  );
  await advance(1000);
  const prose = screen.getByText('The project is clean.');
  const progress = screen.getByTestId('chat-turn-progress');
  expect(progress.previousElementSibling).toContainElement(prose);
  expect(progress.previousElementSibling?.querySelector('[data-testid=chat-message-footer]')).toHaveClass(
    'empty:hidden',
  );
  await advance(4000);
  expect(progress).toHaveTextContent('Thinking');
  expect(screen.queryByRole('button', { name: 'Thinking' })).toBeNull();
  await advance(5000);
  expect(progress).toHaveTextContent('Thinking');
  expect(screen.queryByRole('button', { name: 'Thinking' })).toBeNull();
});

it('keeps Thinking below a visible completion row', async () => {
  show(
    [
      prompt('Check the project'),
      assistant(tools, 'tools', {
        stamps: stamps('user', ['work', 'work'], { completes: [{ call: 'status', status: 'completed' }] }),
      }),
    ],
    start(),
  );
  expect(screen.getByTestId('chat-completed-status')).toBeVisible();
  await advance(5000);
  const completion = screen.getByTestId('chat-completed-status');
  const progress = screen.getByTestId('chat-turn-progress-text');
  expect(completion.compareDocumentPosition(progress) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it.each([false, true])(
  'preserves the first Thinking row spacing as tools arrive (split messages: %s)',
  async (split) => {
    const user = prompt('Check the project');
    const prose = text('Checking the project.');
    const message = (role: 'answer' | 'work') => assistant([prose], 'reply', { stamps: stamps('user', [role]) });
    const view = show([user, message('answer')], start());
    await advance(1000);
    const proseClasses = screen.getByTestId('chat-answer').className;
    const thinking = screen.getByTestId('chat-turn-progress');
    expect(thinking).toHaveTextContent('Thinking');
    const checkProseSpacing = () => {
      const work = screen.getByTestId('chat-step-text');
      expect(work.className).toBe(proseClasses);
      expect(work.closest('[data-work-turn]')).not.toHaveClass('py-0.5');
      expect(work.closest('[data-tr-message]')).not.toHaveClass('pt-3');
    };

    view.update([user, message('work')]);
    checkProseSpacing();
    expect(thinking).toHaveTextContent('Thinking');
    const padding = [...thinking.classList].find((item) => item.startsWith('py-'));
    expect(padding).toBeTruthy();
    view.update(
      split
        ? [user, message('work'), assistant(tools, 'tools', { stamps: stamps('user', ['work', 'work']) })]
        : [user, assistant([prose, ...tools], 'reply', { stamps: stamps('user', ['work', 'work', 'work']) })],
    );
    checkProseSpacing();
    expect(screen.getByTestId('chat-step-group-list').closest('[data-work-turn]')).toHaveClass(padding!);
    expect(thinking).toHaveClass('h-0');
    expect(thinking).not.toHaveClass(padding!);
  },
);

it('reserves the Thinking height for a first command that is still running', async () => {
  const user = prompt('Check the project');
  const view = show([user], start());
  const line = screen.getByTestId('chat-turn-progress-text').closest('[data-slot=trace-line]')!;
  const height = [...line.classList].find((item) => item.startsWith('min-h-'));
  expect(height).toBeTruthy();

  view.update([user, assistant([bash('list', 'ls', running)], 'tools', { stamps: stamps('user', ['work']) })]);
  await advance(5000);
  expect(screen.queryByTestId('chat-turn-progress-text')).toBeNull();
  const button = screen.getByTestId('chat-row-list-toggle');
  expect(button).toHaveAccessibleName(/Running/);
  expect(button.parentElement).toHaveClass(height!);
});
