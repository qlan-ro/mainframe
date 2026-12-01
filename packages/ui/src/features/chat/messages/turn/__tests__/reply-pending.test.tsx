// @vitest-environment jsdom
/**
 * The running turn's progress indicator on the plain list (`TurnProgress`): it shows from the send, below the message
 * sent, before anything comes back, and stays one element at the bottom of the running turn as its rows arrive.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { buildChatExtras } from '../../../runtime/chat-extras';
import { createChatThreadState } from '../../../controller/chat-thread-state';
import type { AcpChatController } from '../../../controller/acp-chat-controller';
import { TurnFixture, assistant, bash, plainList, prompt, running, stamps, text, user } from './fixtures';

vi.mock('../../AssistantForkAction', () => ({ AssistantForkAction: () => null }));
vi.mock('@/lib/api/background-tasks', () => ({
  listBackgroundTasks: vi.fn().mockResolvedValue([]),
  readBackgroundTaskOutput: vi.fn().mockResolvedValue(''),
}));

function assistantClock(): HTMLElement {
  const clocks = screen.getAllByTestId('chat-message-timestamp');
  expect(clocks).toHaveLength(2);
  return clocks[1]!;
}

const progress = () => screen.queryByTestId('chat-turn-progress');
let roots = 0;
type Messages = Parameters<typeof TurnFixture>[0]['messages'];
const fixture = (rootId: string, messages: Messages, owned = true, extras?: unknown, isRunning = true) => (
  <TurnFixture
    rootId={rootId}
    messages={messages}
    isRunning={isRunning}
    scroll={owned ? plainList() : undefined}
    extras={extras}
  />
);
const show = (messages: Messages, owned = true, extras?: unknown) =>
  render(fixture(`pending-${++roots}`, messages, owned, extras));

it('says Thinking as soon as a message is sent, below it, before anything comes back', () => {
  show([user('Go', 'u1')]);
  expect(screen.getByTestId('chat-turn-progress-text')).toHaveTextContent(/^Thinking$/);
  expect(progress()!.previousElementSibling).toHaveTextContent('Go');
  // On the column's edge, as the turn's text and rows are, with a row glyph's spinner and no clock.
  const line = progress()!.querySelector('[role="status"]')!;
  expect(line).not.toHaveClass('px-1');
  expect(line.querySelector('.animate-spin')).toHaveClass('size-3.5');
  expect(progress()).not.toHaveTextContent(/\d/);
  expect(screen.queryByTestId(/^chat-work-header-/)).toBeNull();
  // The stand-in for the reply draws nothing of its own.
  expect(screen.getByTestId('chat-reply-placeholder')).toBeEmptyDOMElement();
});

it('says what else the turn waits on', () => {
  const state = { ...createChatThreadState('chat-fixture'), compacting: true };
  show([user('Go', 'u1')], true, buildChatExtras({} as AcpChatController, 31415, state));
  expect(screen.getByTestId('chat-turn-progress-text')).toHaveTextContent(/^Compacting$/);
});

it('stays one element, hidden while a row runs or text streams, and says Thinking after a quiet second', () => {
  vi.useFakeTimers();
  try {
    const rootId = `pending-${++roots}`;
    const view = render(fixture(rootId, [user('Go', 'u1')]));
    const element = progress();
    expect(screen.getByTestId('chat-turn-progress-text')).toHaveTextContent(/^Thinking$/);
    // A tool runs: its own row shows that, so the indicator hides at once and never repeats its words.
    view.rerender(fixture(rootId, [user('Go', 'u1'), assistant([bash('b', 'ls', running)], 'a1', { running: true })]));
    expect(progress()).toBe(element);
    expect(element).toHaveAttribute('data-phase', 'hidden');
    expect(screen.queryByText('Running ls', { selector: '[data-testid="chat-turn-progress-text"]' })).toBeNull();
    expect(screen.getByTestId('chat-message-list').lastElementChild).toBe(element);
    // Text streams: hidden, and it takes no space (no blank band under the text).
    view.rerender(
      fixture(rootId, [user('Go', 'u1'), assistant([bash('b', 'ls'), text('So far')], 'a1', { running: true })]),
    );
    expect(element).toHaveAttribute('data-phase', 'hidden');
    expect(element).toHaveAttribute('aria-hidden', 'true');
    expect(element).toBeEmptyDOMElement();
    expect(element).toHaveClass('h-0');
    expect(assistantClock().closest('[data-testid="chat-message-footer"]')).not.toBeNull();
    // A quiet gap (the step is over, nothing streams): hidden for its first second, then Thinking.
    view.rerender(fixture(rootId, [user('Go', 'u1'), assistant([bash('b', 'ls')], 'a1', { running: true })]));
    expect(element).toHaveAttribute('data-phase', 'hidden');
    act(() => vi.advanceTimersByTime(900));
    expect(element).toHaveAttribute('data-phase', 'hidden');
    act(() => vi.advanceTimersByTime(200));
    expect(element).toHaveAttribute('data-phase', 'label');
    const assistantRow = element!.previousElementSibling!;
    const clock = element!.querySelector('time[data-testid="chat-message-timestamp"]');
    expect(clock).toHaveTextContent('11:18');
    expect(assistantRow.querySelector('time')).toBeNull();
    expect(screen.getByTestId('chat-turn-progress-text')).toHaveTextContent(/^Thinking$/);
    // The next step hides it again at once.
    view.rerender(
      fixture(rootId, [
        user('Go', 'u1'),
        assistant([bash('b', 'ls'), bash('c', 'pwd', running)], 'a1', { running: true }),
      ]),
    );
    expect(element).toHaveAttribute('data-phase', 'hidden');
    // Once the turn is over it is gone.
    view.rerender(
      fixture(rootId, [user('Go', 'u1'), assistant([bash('b', 'ls'), text('Done')], 'a1')], true, undefined, false),
    );
    expect(progress()).toBeNull();
    expect(assistantClock().closest('[data-testid="chat-message-footer"]')).not.toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

it('moves the answer clock below Thinking after a later tool-only slice', () => {
  vi.useFakeTimers();
  try {
    const rootId = `pending-${++roots}`;
    const messages = [
      prompt('Go', 'u1'),
      assistant([text('Done')], 'a1', { stamps: stamps('u1', ['answer']) }),
      assistant([bash('b', 'ls')], 'a2', { stamps: stamps('u1', ['work']) }),
    ];
    const view = render(fixture(rootId, messages));
    act(() => vi.advanceTimersByTime(1100));
    expect(screen.getByTestId('chat-turn-progress-text')).toHaveTextContent(/^Thinking$/);
    expect(progress()).toContainElement(assistantClock());

    view.rerender(fixture(rootId, messages, true, undefined, false));
    expect(progress()).toBeNull();
    expect(assistantClock().closest('[data-testid="chat-message-footer"]')).not.toBeNull();

    const header = screen.getByTestId(/^chat-work-toggle-/);
    if (header.getAttribute('aria-expanded') === 'false') fireEvent.click(header);
    fireEvent.click(header);
    expect(header).toHaveAttribute('aria-expanded', 'false');
    expect(assistantClock().closest('[data-testid="chat-message-footer"]')).not.toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

it('says Waiting on you while a request waits on the viewer', () => {
  const state = createChatThreadState('chat-fixture');
  const extras = buildChatExtras({} as AcpChatController, 31415, state);
  show([user('Go', 'u1'), assistant([bash('b', 'rm -rf build', running)], 'a1', { running: true })], true, {
    ...extras,
    permissions: { p: { request: { toolUseId: 'b' } } },
  });
  expect(screen.getByTestId('chat-turn-progress-text')).toHaveTextContent(/^Waiting on you$/);
});

it('sits above a prompt queued behind the turn', () => {
  show([user('Go', 'u1'), user('And this', 'q1', { queued: true })]);
  expect(progress()!.nextElementSibling).toHaveTextContent('And this');
  expect(screen.getByTestId('chat-turn-progress-text')).toHaveTextContent(/^Thinking$/);
});

it('leaves the legacy list to its own status row', () => {
  show([user('Go', 'u1')], false);
  expect(screen.getByTestId('chat-reply-placeholder')).toBeInTheDocument();
  expect(progress()).toBeNull();
  expect(screen.getByTestId('chat-thread-running-text')).toHaveTextContent(/^Thinking$/);
});
