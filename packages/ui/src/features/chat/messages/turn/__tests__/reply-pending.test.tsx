// @vitest-environment jsdom
/**
 * The running turn's progress indicator on the plain list (`TurnProgress`): it shows from the send, below the message
 * sent, before anything comes back, and stays one element at the bottom of the running turn as its rows arrive.
 */
import { render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { buildChatExtras } from '../../../runtime/chat-extras';
import { createChatThreadState } from '../../../controller/chat-thread-state';
import type { AcpChatController } from '../../../controller/acp-chat-controller';
import { TurnFixture, assistant, bash, plainList, running, text, user } from './fixtures';

vi.mock('../../AssistantForkAction', () => ({ AssistantForkAction: () => null }));
vi.mock('@/lib/api/background-tasks', () => ({
  listBackgroundTasks: vi.fn().mockResolvedValue([]),
  readBackgroundTaskOutput: vi.fn().mockResolvedValue(''),
}));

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
  expect(screen.queryByTestId(/^chat-work-header-/)).toBeNull();
  // The stand-in for the reply draws nothing of its own.
  expect(screen.getByTestId('chat-reply-placeholder')).toBeEmptyDOMElement();
});

it('says what else the turn waits on', () => {
  const state = { ...createChatThreadState('chat-fixture'), compacting: true };
  show([user('Go', 'u1')], true, buildChatExtras({} as AcpChatController, 31415, state));
  expect(screen.getByTestId('chat-turn-progress-text')).toHaveTextContent(/^Compacting$/);
});

it('stays one element at the bottom of the running turn as its rows arrive', async () => {
  const rootId = `pending-${++roots}`;
  const view = render(fixture(rootId, [user('Go', 'u1')]));
  const element = progress();
  view.rerender(fixture(rootId, [user('Go', 'u1'), assistant([bash('b', 'ls', running)], 'a1', { running: true })]));
  expect(progress()).toBe(element);
  // A phase holds for a second before the next one shows.
  await waitFor(() => expect(screen.getByTestId('chat-turn-progress-text')).toHaveTextContent(/^Running ls$/), {
    timeout: 2000,
  });
  expect(screen.getByTestId('chat-message-list').lastElementChild).toBe(element);
  // While the text streams it says nothing, and keeps its line.
  view.rerender(
    fixture(rootId, [user('Go', 'u1'), assistant([bash('b', 'ls'), text('So far')], 'a1', { running: true })]),
  );
  expect(progress()).toBe(element);
  await waitFor(() => expect(element).toHaveAttribute('data-phase', 'hidden'), { timeout: 2000 });
  expect(element).toHaveAttribute('aria-hidden', 'true');
  expect(screen.queryByTestId('chat-turn-progress-text')).toBeNull();
  // Once the turn is over it is gone.
  view.rerender(
    fixture(rootId, [user('Go', 'u1'), assistant([bash('b', 'ls'), text('Done')], 'a1')], true, undefined, false),
  );
  expect(progress()).toBeNull();
});

it('sits above a prompt queued behind the turn', () => {
  show([user('Go', 'u1'), assistant([bash('b', 'ls', running)], 'a1'), user('And this', 'q1', { queued: true })]);
  expect(progress()!.nextElementSibling).toHaveTextContent('And this');
  expect(screen.getByTestId('chat-turn-progress-text')).toHaveTextContent(/^Running ls$/);
});

it('leaves the legacy list to its own status row', () => {
  show([user('Go', 'u1')], false);
  expect(screen.getByTestId('chat-reply-placeholder')).toBeInTheDocument();
  expect(progress()).toBeNull();
  expect(screen.getByTestId('chat-thread-running-text')).toHaveTextContent(/^Thinking$/);
});
