/** A request is answered above the composer; the turn it holds runs on, with no record yet (G5, T1b). */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import type { ReactNode } from 'react';
import { useUiPrefs } from '@/store/ui-prefs';
import { buildChatExtras } from '../../../runtime/chat-extras';
import { createChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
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
  options: [
    { optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' as const },
    { optionId: 'reject-once', name: 'Reject', kind: 'reject_once' as const },
  ],
};
const gate: ReactNode = (
  <div data-testid="fixture-footer">
    <ChatGateMount />
  </div>
);
const messages = [user('Hi'), assistant([text('I will test it'), bash('guarded', 'npm test', running)], 'a')];
const header = () => screen.getByTestId(/^chat-work-toggle-/);

let roots = 0;
beforeEach(() => {
  roots++;
  useUiPrefs.setState({ finishedWork: 'fold' });
});

/** The thread while the request is pending: it reports itself idle. */
function show(reply: () => Promise<void>, plain = false) {
  const state = createChatThreadState('chat-fixture');
  const extras = buildChatExtras({ replyToPermission: reply } as unknown as AcpChatController, 31415, {
    ...state,
    interactions: { ...state.interactions, permissions: { request: entry } },
  });
  return render(
    <TurnFixture
      rootId={`gate-${roots}`}
      messages={messages}
      extras={extras}
      isRunning={false}
      pending={['guarded']}
      scroll={plain ? plainList() : undefined}
    >
      {gate}
    </TurnFixture>,
  );
}

it('never reads as finished: no record, its progress waits on you, and the step that waits shows', () => {
  show(vi.fn(), true);
  expect(screen.queryByTestId(/^chat-work-toggle-/)).toBeNull();
  expect(screen.getByTestId('chat-turn-progress')).toHaveAttribute('data-phase', 'needs-you');
  expect(screen.getByTestId('chat-turn-progress-text')).toHaveTextContent('Waiting on you');
  // The step that waits is a plain running line; the question is the gate's card, outside the steps (T1k).
  const row = screen.getByTestId('chat-row-guarded');
  expect(row.querySelector('[data-slot="trace-line"]')).toHaveAttribute('data-status', 'running');
  expect(row.querySelector('[data-status="warn"]')).toBeNull();
  expect(screen.queryByTestId('chat-row-guarded-receipt')).toBeNull();
  expect(row.closest('[data-testid="chat-thread-gate-slot"]')).toBeNull();
  // The reply isn't done, so it offers no copy of itself; the viewer's own message does.
  expect(screen.getAllByTestId('chat-message-copy')).toHaveLength(1);
});

it.each(['allow-once', 'reject-once'] as const)('answers %s while the turn waits', async (optionId) => {
  installGateLayout();
  onTestFinished(() => void vi.restoreAllMocks());
  const reply = vi.fn().mockResolvedValue(undefined);
  show(reply);
  expect(screen.getByTestId('chat-thread-gate-slot')).toBeInTheDocument();
  await waitFor(() => expect(screen.getByTestId('chat-gate-guard')).toHaveAttribute('data-armed'));
  fireEvent.click(screen.getByRole('button', { name: optionId === 'allow-once' ? 'Allow once' : 'Reject' }));
  expect(reply).toHaveBeenCalledWith(expect.objectContaining({ requestId: 'request' }), optionId);
});

it.each([
  ['running', 'Waiting on you'],
  // Stopping outranks the request in the turn's progress.
  ['cancelling', 'Stopping'],
  // A background agent's request, whose call isn't loaded: the newest turn doesn't wait on it, and is over.
  ['idle', 'over'],
] as const)('reads a request whose call is not here by the run, %s, not by the thread', (type, standing) => {
  const state = createChatThreadState('chat-fixture');
  const extras = buildChatExtras({} as AcpChatController, 31415, {
    ...state,
    runState: { type },
    interactions: { ...state.interactions, permissions: { request: entry } },
  });
  render(
    <TurnFixture
      rootId={`gate-${roots}`}
      messages={[user('Hi'), assistant([bash('b', 'ls'), text('One moment')], 'a')]}
      extras={extras}
      isRunning={false}
      pending={['guarded']}
      scroll={plainList()}
    />,
  );
  if (standing === 'over') {
    expect(header()).toHaveAccessibleName(/^Worked/);
    expect(screen.queryByTestId('chat-turn-progress')).toBeNull();
  } else {
    expect(screen.queryByTestId(/^chat-work-toggle-/)).toBeNull();
    expect(screen.getByTestId('chat-turn-progress-text')).toHaveTextContent(standing);
  }
});
