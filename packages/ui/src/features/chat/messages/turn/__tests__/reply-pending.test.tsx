// @vitest-environment jsdom
/** Between a send and the turn's first output the plain list says the turn is being worked on (`ReplyPending`). */
import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { buildChatExtras } from '../../../runtime/chat-extras';
import { createChatThreadState } from '../../../controller/chat-thread-state';
import type { AcpChatController } from '../../../controller/acp-chat-controller';
import type { TranscriptScrollController } from '../../../thread/transcript-scroll-context';
import { TurnFixture, assistant, bash, user } from './fixtures';

vi.mock('../../AssistantForkAction', () => ({ AssistantForkAction: () => null }));
vi.mock('@/lib/api/background-tasks', () => ({
  listBackgroundTasks: vi.fn().mockResolvedValue([]),
  readBackgroundTaskOutput: vi.fn().mockResolvedValue(''),
}));

const list = (owned: boolean): TranscriptScrollController => ({
  owned,
  viewportElement: { current: null },
  isFollowing: () => true,
  beginInteraction: () => () => undefined,
});
const pending = () => screen.queryByTestId('chat-reply-pending');
let roots = 0;
const show = (messages: Parameters<typeof TurnFixture>[0]['messages'], owned = true, extras?: unknown) =>
  render(
    <TurnFixture rootId={`pending-${++roots}`} messages={messages} isRunning scroll={list(owned)} extras={extras} />,
  );

it('says Thinking as soon as a message is sent, before anything comes back', () => {
  show([user('Go', 'u1')]);
  expect(screen.getByRole('status')).toHaveTextContent(/^Thinking$/);
  expect(pending()).toBeVisible();
  expect(screen.queryByTestId(/^chat-work-header-/)).toBeNull();
});

it('says what else the turn waits on', () => {
  const state = { ...createChatThreadState('chat-fixture'), compacting: true };
  show([user('Go', 'u1')], true, buildChatExtras({} as AcpChatController, 31415, state));
  expect(screen.getByRole('status')).toHaveTextContent(/^Compacting$/);
});

it('draws nothing once the turn has said or done something: its own rows say so', () => {
  // A queued prompt is the last message, so the stand-in is there, under a turn that already works.
  show([user('Go', 'u1'), assistant([bash('b', 'ls')], 'a1'), user('And this', 'q1', { queued: true })]);
  expect(screen.getByTestId('chat-reply-placeholder')).toBeInTheDocument();
  expect(pending()).toBeNull();
});

it('leaves the legacy list to its own status row', () => {
  show([user('Go', 'u1')], false);
  expect(screen.getByTestId('chat-reply-placeholder')).toBeInTheDocument();
  expect(pending()).toBeNull();
});
