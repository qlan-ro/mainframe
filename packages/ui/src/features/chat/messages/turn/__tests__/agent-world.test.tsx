/** What a sub-agent's row knows of its chat, and in whose scope its actions run (T1c, W8). */
import { fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { ThreadMessage } from '@assistant-ui/react';
import { useLayoutStore } from '@/store/layout';
import { onSurfaceIntent } from '@/store/surface-intents';
import { createChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { OwnChatStateProvider } from '../../../runtime/own-chat-state';
import { ChatFileBasesContext } from '../../../tools/chat-file-bases';
import { useWorkflowRun } from '../../../workflow/use-workflow-run';
import type { ToolPart } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { AgentSteps } from '../AgentSteps';
import { AgentWorldProvider, useAgentWork, type AgentWorld } from '../agent-world';
import { TranscriptScopeProvider } from '../transcript-scope';
import { TurnFixture, assistant, running, text, tool, user, openAgentWork } from './fixtures';

vi.mock('../../AssistantForkAction', () => ({ AssistantForkAction: () => null }));
vi.mock('@/lib/api/background-tasks', () => ({
  listBackgroundTasks: vi.fn().mockResolvedValue([]),
  readBackgroundTaskOutput: vi.fn(),
}));

const open = { ...tool({ toolCallId: 'call', toolName: 'Task', ...running }), status: { type: 'running' } } as ToolPart;
const scope = { rootThreadId: 'r', chatId: 'parent', ancestors: [], pendingToolIds: new Set<string>() };

function workIn(world?: AgentWorld, live?: boolean) {
  const wrapper = ({ children }: { children: ReactNode }) => {
    const inner = <TranscriptScopeProvider value={{ ...scope, live }}>{children}</TranscriptScopeProvider>;
    return world ? <AgentWorldProvider value={world}>{inner}</AgentWorldProvider> : inner;
  };
  return renderHook(() => useAgentWork(open), { wrapper }).result.current;
}
const runs: AgentWorld = { runs: true, tasks: null, live: true };

it.each<[string, AgentWorld | undefined, boolean | undefined, 'running' | 'unknown']>([
  ['its chat and its part do', runs, undefined, 'running'],
  ['another part of its chat is over', { ...runs, over: new Set(['other']) }, undefined, 'running'],
  ['its part is over', { ...runs, over: new Set(['call']) }, undefined, 'unknown'],
  ['what holds it is over', runs, false, 'unknown'],
  ['nothing is known of its chat', undefined, undefined, 'unknown'],
  ['its chat is idle', { ...runs, runs: false }, undefined, 'unknown'],
  ['the connection is lost', { ...runs, live: false }, undefined, 'unknown'],
])('reads an open call, when %s', (_when, world, live, status) => {
  const work = workIn(world, live);
  // Not said to run is not said to have ended either.
  const running = status === 'running';
  expect([work.status, work.outcome, work.standing !== null]).toEqual([status, running ? 'going' : 'unknown', running]);
});

const tabs = () => useLayoutStore.getState().run?.panes.flatMap((pane) => pane.tabs) ?? [];
beforeEach(() =>
  useLayoutStore.setState({ layout: { top: ['chat'], topFlex: {} }, run: null, activeSessionId: 'column' }),
);

const agent = (over: object = {}) =>
  tool({
    toolCallId: 'agent',
    toolName: 'Task',
    args: { subagent_type: 'worker', description: 'Inspect files', prompt: 'Look' },
    result: 'done',
    ...over,
  });

it('opens as an agent tab in the workspace, once, by its call', () => {
  render(<TurnFixture rootId="opens" messages={[user('Hi'), assistant([agent(), text('Done')], 'm')]} />);
  fireEvent.click(screen.getByTestId(/^chat-work-toggle-/));
  const action = screen.getByTestId('chat-task-open-agent');
  expect(action).toHaveAttribute('data-transcript-desktop-action');
  expect(action).toHaveAccessibleName('Open Inspect files in the workspace');
  fireEvent.click(action);
  fireEvent.click(action);
  expect(tabs()).toEqual([
    {
      id: 'agent-agent',
      kind: 'agent',
      mode: 'preview',
      title: 'Inspect files',
      chatId: 'chat-fixture',
      toolCallId: 'agent',
      messageId: 'm',
    },
  ]);
  expect(useLayoutStore.getState().layout.top).toEqual(['chat', 'workspace']);
});

/** An agent's steps in the workspace, whose chat is not the one in the column. */
function InTab({ messages }: { messages: readonly ThreadMessage[] }) {
  const bases = { worktreePath: '/wt/parent', projectPath: '/proj' };
  return (
    <TurnFixture rootId="tab" messages={[user('Hi')]}>
      <TranscriptScopeProvider value={scope}>
        <ChatFileBasesContext.Provider value={bases}>
          <div data-testid="tab">
            <AgentSteps bare messages={messages} messageId="m" toolCallId="outer" outcome="done" />
          </div>
        </ChatFileBasesContext.Provider>
      </TranscriptScopeProvider>
    </TurnFixture>
  );
}

it('opens its own agents and files as its parent’s, not as the conversation’s', () => {
  const intents: unknown[] = [];
  const off = onSurfaceIntent((intent) => intents.push(intent));
  const read = tool({ toolCallId: 'read', args: { file_path: '/wt/parent/src/a.ts' } });
  render(<InTab messages={[assistant([agent(), read], 'n')]} />);
  openAgentWork();
  const tab = within(screen.getByTestId('tab'));
  fireEvent.click(tab.getByTestId('chat-task-open-agent'));
  expect(tabs().map(({ chatId }) => chatId)).toEqual(['parent']);
  expect(tab.getByTestId('chat-row-read')).toHaveTextContent(/src\/a\.ts/);
  expect(tab.getByTestId('chat-row-read')).not.toHaveTextContent('/wt/parent');
  const openFile = tab.getByTestId('chat-row-open-file-read');
  expect(openFile).toHaveAttribute('data-transcript-desktop-action');
  fireEvent.click(openFile);
  // Opening a file reveals the workspace first (#439), then opens it there.
  expect(intents).toEqual([
    { type: 'activate-surface', surface: 'workspace' },
    expect.objectContaining({ type: 'open-file', path: '/wt/parent/src/a.ts' }),
  ]);
  off();
});

it('reads a workflow of its parent’s from its parent’s state', () => {
  const run = { taskId: 'w', workflowName: 'deploy' };
  const state = { ...createChatThreadState('parent'), workflowRuns: { w: run } } as never;
  const wrapper = ({ children }: { children: ReactNode }) => (
    <TurnFixture rootId="own" messages={[]}>
      <OwnChatStateProvider value={state}>{children}</OwnChatStateProvider>
    </TurnFixture>
  );
  expect(renderHook(() => useWorkflowRun('w'), { wrapper }).result.current).toBe(run);
  expect(renderHook(() => useWorkflowRun('x'), { wrapper }).result.current).toBeUndefined();
});

it.each([
  ['completed', 'result', 'completed'],
  ['failed', 'result', 'failed'],
  ['stopped', 'result', 'stopped'],
  ['completed', 'notification', 'completed'],
  ['unknown', undefined, 'Open to see status'],
])('shows the historical %s row from %s', (status, source, receipt) => {
  const part = agent({
    providerMetadata: {
      mainframe: {
        subagentFact: {
          status,
          source,
          summary: 'Files checked',
          durationMs: 2000,
          toolUseCount: 3,
          tokens: 45,
        },
      },
    },
  });
  render(<TurnFixture rootId={`historical-${status}-${source}`} messages={[user('Hi'), assistant([part], 'm')]} />);
  for (const folded of screen.queryAllByRole('button', { expanded: false })) fireEvent.click(folded);
  const row = screen.getByTestId('chat-row-agent-receipt');
  expect(row).toHaveTextContent(receipt);
  expect(row).not.toHaveTextContent('3 tools');
  const toggle = screen.getByTestId('chat-row-agent-toggle');
  if (toggle.getAttribute('aria-expanded') === 'false') fireEvent.click(toggle);
  const body = screen.getByTestId('chat-row-agent-body');
  expect(body).toHaveTextContent('3 tools');
  expect(body).toHaveTextContent('45 tokens');
});
