// @vitest-environment jsdom
/**
 * A sub-agent's transcript, inline and in its tab (`AgentSteps`), has the chat's turn presentation (`nested-turns.tsx`):
 * while it runs its steps show with one progress indicator under them and no record; once it is over its work folds
 * into "Worked for".
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { ThreadMessage } from '@assistant-ui/react';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useUiPrefs } from '@/store/ui-prefs';
import { buildChatExtras } from '../../../runtime/chat-extras';
import { createChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import type { AcpChatController } from '../../../controller/acp-chat-controller';
import { TurnFixture, assistant, bash, prompt, running, stamp, text, user } from './fixtures';
import { AgentSteps, type AgentStepsProps } from '../AgentSteps';
import { AgentWorldProvider, type AgentWorld } from '../agent-world';

vi.mock('../../AssistantForkAction', () => ({ AssistantForkAction: () => null }));
vi.mock('@/lib/api/background-tasks', () => ({
  listBackgroundTasks: vi.fn().mockResolvedValue([]),
  readBackgroundTaskOutput: vi.fn().mockResolvedValue(''),
}));

let roots = 0;
beforeEach(() => {
  roots++;
  useUiPrefs.setState({ finishedWork: 'fold' });
});

const PROMPT = 'Review the diff';

const NO_WORLD: AgentWorld = { runs: false, tasks: null, live: false };

function show(
  messages: readonly ThreadMessage[],
  props: Partial<AgentStepsProps> = {},
  { extras, world = NO_WORLD }: { extras?: unknown; world?: AgentWorld } = {},
) {
  return render(
    <TurnFixture rootId={`nested-${roots}`} messages={[user('Go'), assistant([text('Host')], 'host')]} extras={extras}>
      <TooltipProvider>
        <AgentWorldProvider value={world}>
          <div data-testid="agent">
            <AgentSteps
              messages={messages}
              messageId="host"
              toolCallId="agent"
              prompt={PROMPT}
              outcome="done"
              {...props}
            />
          </div>
        </AgentWorldProvider>
      </TooltipProvider>
    </TurnFixture>,
  );
}
const agent = () => within(screen.getByTestId('agent'));
const facts = { facts: { durationMs: 3000, end: 'finished' as const } };

it('shows a running agent’s steps as they come, with its progress indicator under them and no record', () => {
  show(
    [
      prompt(PROMPT, 'p'),
      assistant([bash('b', 'ls', running)], 'a', { running: true, stamps: [stamp('p', 'work', facts)] }),
    ],
    { outcome: 'going' },
  );
  expect(agent().getByTestId('chat-row-b')).toBeVisible();
  expect(agent().queryByTestId(/^chat-work-header-/)).toBeNull();
  // The running row says what it does; the indicator under the steps repeats nothing.
  expect(agent().getByTestId('chat-agent-progress')).toHaveAttribute('data-phase', 'hidden');
  expect(agent().getByTestId('chat-agent-steps').lastElementChild).toBe(agent().getByTestId('chat-agent-progress'));
});

it('hides a running agent’s indicator while its text streams', () => {
  show(
    [
      prompt(PROMPT, 'p'),
      assistant([bash('b', 'ls'), text('So far')], 'a', {
        running: true,
        stamps: [stamp('p', 'work', facts), stamp('p', 'work')],
      }),
    ],
    { outcome: 'going' },
  );
  expect(agent().getByTestId('chat-agent-progress')).toHaveAttribute('data-phase', 'hidden');
  expect(agent().queryByTestId('chat-agent-progress-text')).toBeNull();
});

it('folds a finished agent’s work into “Worked for”, keeps its result, and opens on a click', () => {
  show(
    [
      prompt(PROMPT, 'p'),
      assistant([bash('b', 'git diff'), text('Looks right.')], 'a', {
        stamps: [stamp('p', 'work', facts), stamp('p', 'answer')],
      }),
    ],
    { outcome: 'done' },
  );
  const toggle = agent().getByTestId(/^chat-work-toggle-/);
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(toggle).toHaveAccessibleName(/^Finished: Worked for 3s/);
  expect(agent().queryByTestId('chat-row-b')).toBeNull();
  expect(agent().queryByTestId('chat-agent-progress')).toBeNull();
  expect(agent().getByTestId('chat-agent-result')).toHaveTextContent('Looks right.');
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  expect(agent().getByTestId('chat-row-b')).toBeVisible();
});

it('keeps a running agent’s turn open between its steps, with no record, and says Thinking after a quiet second', () => {
  vi.useFakeTimers();
  try {
    show([prompt(PROMPT, 'p'), assistant([bash('b', 'ls')], 'a', { stamps: [stamp('p', 'work', facts)] })], {
      outcome: 'going',
    });
    expect(agent().queryByTestId(/^chat-work-header-/)).toBeNull();
    expect(agent().getByTestId('chat-row-b')).toBeVisible();
    expect(agent().getByTestId('chat-agent-progress')).toHaveAttribute('data-phase', 'hidden');
    act(() => vi.advanceTimersByTime(1100));
    expect(agent().getByTestId('chat-agent-progress-text')).toHaveTextContent(/^Thinking$/);
  } finally {
    vi.useRealTimers();
  }
});

it('keeps a running agent’s indicator hidden while a command it started and that returned still runs', async () => {
  // The command's row shows its clock: Thinking under it would say the same twice.
  const task = { id: 'b1', kind: 'command', toolUseId: 'srv', status: 'running', startedAt: 1 };
  const world = { runs: true, tasks: [task], live: true } as unknown as AgentWorld;
  const state = createChatThreadState('chat-fixture');
  const backgroundTasks = { b1: { id: 'b1', kind: 'command', description: 'Start the dev server', startedAt: 1 } };
  const extras = buildChatExtras({} as AcpChatController, 31415, { ...state, backgroundTasks } as typeof state);
  const server = bash('srv', 'pnpm dev', {
    args: { command: 'pnpm dev', description: 'Start the dev server', run_in_background: true },
    result: 'Command running in background with ID: b1',
  });
  show(
    [prompt(PROMPT, 'p'), assistant([server], 'a', { stamps: [stamp('p', 'work', facts)] })],
    { outcome: 'going' },
    { extras, world },
  );
  await act(() => new Promise((resolve) => setTimeout(resolve, 1200)));
  expect(agent().getByTestId('chat-agent-progress')).toHaveAttribute('data-phase', 'hidden');
  expect(agent().queryByTestId('chat-agent-progress-text')).toBeNull();
});
