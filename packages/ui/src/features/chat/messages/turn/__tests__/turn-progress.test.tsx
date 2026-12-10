/** What the running turn says it does now, and where: its progress line on the plain list, its status row on the other. */
import { act, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ThreadMessage } from '@assistant-ui/react';
import { createChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { useUiPrefs } from '@/store/ui-prefs';
import type { AcpChatController } from '../../../controller/acp-chat-controller';
import { buildChatExtras } from '../../../runtime/chat-extras';
import { assistant, bash, plainList, prompt, running, stamps, text, user } from './fixtures';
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
const progress = () => screen.queryByTestId('chat-turn-progress');
const said = () => screen.queryByTestId('chat-turn-progress-text')?.textContent;
const plain = { isRunning: true, scroll: plainList() };

it('shows a shimmering Thinking line below the sent message immediately, then what else the turn waits on', async () => {
  const messages = [user('Go', 'u1')];
  const view = show(messages, plain);
  expect(said()).toBe('Thinking');
  expect(progress()!.previousElementSibling).toHaveTextContent('Go');
  expect(progress()).not.toHaveTextContent(/\d/);
  const line = progress()!.querySelector('[role="status"]')!;
  expect(line).toHaveAttribute('data-status', 'running');
  expect(line).not.toHaveClass('px-1');
  expect(line.className).toContain('data-[status=running]:*:data-[slot=trace-title]:shimmer');
  expect(line.querySelector('[data-slot=trace-title]')).toHaveClass('motion-reduce:shimmer-none');
  expect(line.querySelector('.animate-spin, [data-slot=spinner], [data-slot=trace-icon]')).toBeNull();
  expect(screen.queryByTestId(/^chat-work-header-/)).toBeNull();
  // The stand-in for the reply draws nothing of its own.
  expect(screen.getByTestId('chat-reply-placeholder')).toBeEmptyDOMElement();

  const state = { ...createChatThreadState('chat-fixture'), compacting: true };
  view.update(messages, { extras: buildChatExtras({} as AcpChatController, 31415, state) });
  await advance(1000);
  expect(said()).toBe('Compacting');
});

it('stays one element, hidden while a row runs or text streams, and says Thinking after a quiet second', async () => {
  const turn = (live: boolean, ...content: Parameters<typeof assistant>[0]) => [
    user('Go', 'u1'),
    assistant(content, 'a1', { running: live }),
  ];
  const view = show([user('Go', 'u1')], plain);
  const element = progress();
  const padding = /py-\S+/.exec(element!.className)![0];
  // A tool runs: its own row shows that, so the indicator hides at once and never repeats its words.
  view.update(turn(true, bash('b', 'ls', running)));
  expect(progress()).toBe(element);
  expect(element).toHaveAttribute('data-phase', 'hidden');
  expect(screen.getByTestId('chat-message-list').lastElementChild).toBe(element);
  // The row stands where the line stood.
  expect(screen.getByTestId('chat-row-b').closest('[data-work-turn]')).toHaveClass(padding);
  expect(element).not.toHaveClass(padding);
  // Text streams: hidden, and it takes no space (no blank band under the text).
  view.update(turn(true, bash('b', 'ls'), text('So far')));
  expect(element).toHaveAttribute('data-phase', 'hidden');
  expect(element).toHaveAttribute('aria-hidden', 'true');
  expect(element).toBeEmptyDOMElement();
  expect(element).toHaveClass('h-0');
  // A quiet gap (the step is over, nothing streams): hidden for its first second, then Thinking.
  view.update(turn(false, bash('b', 'ls'), text('Checked')));
  await advance(999);
  expect(element).toHaveAttribute('data-phase', 'hidden');
  await advance(1);
  expect(element).toHaveAttribute('data-phase', 'label');
  expect(said()).toBe('Thinking');
  // The next step hides it again at once.
  view.update(turn(true, bash('b', 'ls'), bash('c', 'pwd', running)));
  expect(element).toHaveAttribute('data-phase', 'hidden');
  // Once the turn is over it is gone.
  view.update(turn(false, bash('b', 'ls'), text('Done')), { isRunning: false });
  expect(progress()).toBeNull();
});

const asked = prompt('Check the project');
const tools = [bash('list', 'ls'), bash('status', 'git status')];
const steer = (flags: object): ThreadMessage => ({
  ...prompt('Check this too', 'steer', { turn: 'user', part: 1 }, flags),
  content: [
    { type: 'image', image: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7' },
    text('Check this too'),
  ],
});
const image = () => screen.getByRole('button', { name: 'View image full size' });
const done = { completes: [{ call: 'status', status: 'completed' as const }] };

it.each<[string, ThreadMessage[], () => HTMLElement]>([
  ['a delivered steering message', [asked, steer({ steered: true })], image],
  ['a queued steering message', [asked, steer({ queued: true, steered: true })], image],
  [
    'a prompt queued behind the turn',
    [asked, user('And this', 'q', { queued: true })],
    () => screen.getByText('And this'),
  ],
  [
    'prose',
    [asked, assistant([...tools, text('It is clean.')], 'a', { stamps: stamps('user', ['work', 'work', 'work']) })],
    () => screen.getByText('It is clean.'),
  ],
  [
    'a completion row',
    [asked, assistant(tools, 'a', { stamps: stamps('user', ['work', 'work'], done) })],
    () => screen.getByTestId('chat-completed-status'),
  ],
])('keeps Thinking on its own line directly below %s, however long it lasts', async (_what, messages, last) => {
  show(messages, plain);
  for (const ms of [5000, 5000]) {
    await advance(ms);
    expect(said()).toBe('Thinking');
    expect(progress()!.previousElementSibling).toContainElement(last());
    expect(screen.queryByRole('button', { name: 'Thinking' })).toBeNull();
  }
});

it('says it in the virtualized list’s own status row, below the reply, which has no clock meanwhile', async () => {
  const turn = (live: boolean) => [
    asked,
    assistant([text('Checking the project.'), ...tools], 'a', {
      running: live,
      stamps: stamps('user', ['work', 'work', 'work']),
    }),
  ];
  const view = show([asked], { isRunning: true });
  expect(progress()).toBeNull();
  expect(screen.getByTestId('chat-thread-running-text')).toHaveTextContent(/^Thinking$/);

  view.update(turn(true));
  await advance(1000);
  const reply = within(screen.getByTestId('chat-assistant-message'));
  const group = reply.getByRole('button', { name: /Ran 2 commands/ });
  const thinking = screen.getByText('Thinking', { selector: ':not(.sr-only)' });
  expect(group.compareDocumentPosition(thinking)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  expect(reply.queryByTestId('chat-message-timestamp')).toBeNull();
  expect(reply.getByTestId('chat-message-footer')).toHaveClass('empty:hidden');

  view.update(turn(false), { isRunning: false });
  expect(screen.queryByTestId('chat-turn-status')).toBeNull();
  expect(reply.getAllByTestId('chat-message-timestamp')).toHaveLength(1);
});
