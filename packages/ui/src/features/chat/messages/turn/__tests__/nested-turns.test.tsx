/**
 * A sub-agent's transcript, inline and in its tab (`AgentSteps`), has the chat's turn presentation (`nested-turns.tsx`):
 * while it runs its steps show with one progress indicator under them and no record; once it is over its work folds
 * into "Worked for".
 */
import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ThreadMessage } from '@assistant-ui/react';
import { useUiPrefs } from '@/store/ui-prefs';
import { buildChatExtras } from '../../../runtime/chat-extras';
import { createChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import type { AcpChatController } from '../../../controller/acp-chat-controller';
import { assistant, bash, prompt, running, stamp, text, user } from './fixtures';
import { AgentSteps } from '../AgentSteps';
import { AgentWorldProvider, type AgentWorld } from '../agent-world';
import { show } from './transcript-harness';

vi.mock('../../AssistantForkAction', () => ({ AssistantForkAction: () => null }));
vi.mock('@/lib/api/background-tasks', () => ({
  listBackgroundTasks: vi.fn().mockResolvedValue([]),
  readBackgroundTaskOutput: vi.fn().mockResolvedValue(''),
}));

beforeEach(() => {
  vi.useFakeTimers();
  useUiPrefs.setState({ finishedWork: 'fold' });
});
afterEach(() => vi.useRealTimers());

/** The agent starts a dev server, which the chat and the daemon's list say still runs. */
const task = { id: 'b1', kind: 'command', toolUseId: 'srv', status: 'running', startedAt: 1 };
const world = { runs: true, tasks: [task], live: true } as unknown as AgentWorld;
const extras = buildChatExtras({} as AcpChatController, 31415, {
  ...createChatThreadState('chat-fixture'),
  backgroundTasks: { b1: { id: 'b1', kind: 'command', description: 'Start the dev server', startedAt: 1 } },
} as unknown as ReturnType<typeof createChatThreadState>);
const server = bash('srv', 'pnpm dev', {
  args: { command: 'pnpm dev', run_in_background: true },
  result: 'Command running in background with ID: b1',
});

const PROMPT = 'Review the diff';
const work = stamp('p', 'work', { facts: { durationMs: 3000, end: 'finished' } });
function showAgent(reply: ThreadMessage, outcome: 'going' | 'done') {
  const messages = [prompt(PROMPT, 'p'), reply];
  const steps = { messages, messageId: 'host', toolCallId: 'agent', prompt: PROMPT, outcome };
  show([user('Go'), assistant([text('Host')], 'host')], {
    extras,
    children: (
      <AgentWorldProvider value={world}>
        <div data-testid="agent">
          <AgentSteps {...steps} />
        </div>
      </AgentWorldProvider>
    ),
  });
  return within(screen.getByTestId('agent'));
}

it.each([
  // The running row says what it does; the indicator under the steps repeats nothing.
  ['a call runs', assistant([bash('b', 'ls', running)], 'a', { running: true, stamps: [work] }), undefined],
  ['its text streams', assistant([bash('b', 'ls'), text('So far')], 'a', { running: true, stamps: [work] }), undefined],
  // The command's row shows its clock.
  ['a command that returned still runs', assistant([server], 'a', { stamps: [work] }), undefined],
  ['nothing shows what it does', assistant([bash('b', 'ls')], 'a', { stamps: [work] }), 'Thinking'],
])('shows a running agent’s steps with no record, and a quiet second later what it does: %s', (_what, reply, says) => {
  const agent = showAgent(reply, 'going');
  expect(agent.getByTestId(/^chat-row-(b|srv)$/)).toBeVisible();
  expect(agent.queryByTestId(/^chat-work-header-/)).toBeNull();
  const progress = agent.getByTestId('chat-agent-progress');
  expect(progress).toHaveAttribute('data-phase', 'hidden');
  expect(agent.getByTestId('chat-agent-steps').lastElementChild).toBe(progress);
  act(() => vi.advanceTimersByTime(1100));
  expect(agent.queryByTestId('chat-agent-progress-text')?.textContent).toBe(says);
});

it('folds a finished agent’s work into “Worked for”, keeps its result, and opens on a click', () => {
  const agent = showAgent(
    assistant([bash('b', 'git diff'), text('Looks right.')], 'a', { stamps: [work, stamp('p', 'answer')] }),
    'done',
  );
  const toggle = agent.getByTestId(/^chat-work-toggle-/);
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(toggle).toHaveAccessibleName(/^Finished: Worked for 3s/);
  expect(agent.queryByTestId('chat-row-b')).toBeNull();
  expect(agent.queryByTestId('chat-agent-progress')).toBeNull();
  expect(agent.getByTestId('chat-agent-result')).toHaveTextContent('Looks right.');
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  expect(agent.getByTestId('chat-row-b')).toBeVisible();
});
