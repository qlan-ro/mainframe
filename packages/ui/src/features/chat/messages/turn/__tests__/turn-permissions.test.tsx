/** A request is answered above the composer; the turn it holds runs on, with no record yet (G5, T1b). */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import { useUiPrefs } from '@/store/ui-prefs';
import { buildChatExtras } from '../../../runtime/chat-extras';
import {
  createChatThreadState,
  type ChatThreadState,
} from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import type { AcpChatController } from '../../../controller/acp-chat-controller';
import { installGateLayout } from '../../../gates/__tests__/gate-layout';
import { ChatGateMount } from '../../../gates/ChatGateMount';
import { TurnFixture, assistant, bash, plainList, running, text, user } from './fixtures';

vi.mock('../../AssistantForkAction', () => ({ AssistantForkAction: () => null }));
vi.mock('@/lib/api/background-tasks', () => ({
  listBackgroundTasks: vi.fn().mockResolvedValue([]),
  readBackgroundTaskOutput: vi.fn().mockResolvedValue(''),
}));

const entry = {
  requestId: 'request',
  askedAt: 1,
  request: {
    requestId: 'request',
    toolUseId: 'guarded',
    toolName: 'Bash',
    input: { command: 'npm test' },
    suggestions: [],
  },
  options: [{ optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' as const }],
};

let roots = 0;
beforeEach(() => {
  roots++;
  useUiPrefs.setState({ finishedWork: 'fold' });
});

/** The thread while the request is pending: it reports itself idle. */
function show(parts: Parameters<typeof assistant>[0], over: Partial<ChatThreadState> = {}) {
  const state = createChatThreadState('chat-fixture');
  const reply = vi.fn().mockResolvedValue(undefined);
  const extras = buildChatExtras({ replyToPermission: reply } as unknown as AcpChatController, 31415, {
    ...state,
    interactions: { ...state.interactions, permissions: { request: entry } },
    ...over,
  });
  render(
    <TurnFixture
      rootId={`gate-${roots}`}
      messages={[user('Hi'), assistant(parts, 'a')]}
      extras={extras}
      isRunning={false}
      pending={['guarded']}
      scroll={plainList()}
    >
      <ChatGateMount />
    </TurnFixture>,
  );
  return reply;
}

it('never reads as finished while it waits on the answer its gate takes: no record, and the step that waits shows', async () => {
  installGateLayout();
  onTestFinished(() => void vi.restoreAllMocks());
  const reply = show([text('I will test it'), bash('guarded', 'npm test', running)]);
  expect(screen.queryByTestId(/^chat-work-toggle-/)).toBeNull();
  expect(screen.getByTestId('chat-turn-progress')).toHaveAttribute('data-phase', 'needs-you');
  expect(screen.getByTestId('chat-turn-progress-text')).toHaveTextContent('Waiting on you');
  // The step that waits is a plain running line; the question is the gate's card, outside the steps (T1k).
  const row = screen.getByTestId('chat-row-guarded');
  expect(row.querySelector('[data-slot="trace-line"]')).toHaveAttribute('data-status', 'running');
  expect(row.querySelector('[data-status="warn"]')).toBeNull();
  expect(screen.queryByTestId('chat-row-guarded-receipt')).toBeNull();
  expect(screen.getByTestId('chat-thread-gate-slot')).not.toContainElement(row);
  // The reply isn't done, so it offers no copy of itself; the viewer's own message does.
  expect(screen.getAllByTestId('chat-message-copy')).toHaveLength(1);

  await waitFor(() => expect(screen.getByTestId('chat-gate-guard')).toHaveAttribute('data-armed'));
  fireEvent.click(screen.getByRole('button', { name: 'Allow once' }));
  expect(reply).toHaveBeenCalledWith(expect.objectContaining({ requestId: 'request' }), 'allow-once');
});

it.each([
  ['running', 'Waiting on you'],
  // Stopping outranks the request in the turn's progress.
  ['cancelling', 'Stopping'],
  // A background agent's request, whose call isn't loaded: the newest turn doesn't wait on it, and is over.
  ['idle', undefined],
] as const)('reads a request whose call is not here by the run, %s, not by the thread', (type, progress) => {
  show([bash('b', 'ls'), text('One moment')], { runState: { type } });
  expect(screen.queryAllByRole('button', { name: /^Worked/ })).toHaveLength(progress ? 0 : 1);
  expect(screen.queryAllByTestId(/^chat-work-toggle-/)).toHaveLength(progress ? 0 : 1);
  const line = screen.queryByTestId('chat-turn-progress-text');
  if (progress) expect(line).toHaveTextContent(progress);
  else expect(line).toBeNull();
});
