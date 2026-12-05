import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, screen, act, fireEvent, waitFor } from '@testing-library/react';
import {
  ARGS,
  HistoricalAgentSteps,
  SubagentTabBody,
  TooltipProvider,
  TurnFixture,
  bash,
  body,
  controller,
  failed,
  historyKey,
  loadSubagentPage,
  onSurfaceIntent,
  registerSideChat,
  restoreConversations,
  show,
  step,
  turnAssistant,
  useActiveBasesStore,
  useLayoutStore,
  useSubagentHistoryStore,
  user,
  world,
} from './subagent-tab-body-fixture';

describe('a call outside the loaded history', () => {
  it('loads the history that holds it', async () => {
    world.hasMore = true;
    await show(null);
    expect(controller.loadEarlierLive).toHaveBeenCalledWith('call-1');
    expect(screen.getByRole('status')).toHaveTextContent('Loading the sub-agent…');
  });

  it('says so when there is none', async () => {
    await show(null);
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Not in this transcript'));
  });

  it('says why it could not be loaded', async () => {
    world.hasMore = true;
    controller.loadEarlierLive.mockRejectedValue(new Error('daemon is away'));
    await show(null);
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('daemon is away'));
  });
});

describe('opened from a chat in another worktree than the conversation', () => {
  const paths: string[] = [];
  let stop: () => void;
  beforeEach(() => {
    paths.length = 0;
    useActiveBasesStore.setState({ bases: { worktreePath: '/wt/column', projectPath: '/proj' }, scopeKey: null });
    stop = onSurfaceIntent((intent) => intent.type === 'open-file' && paths.push(intent.path));
  });
  afterEach(() => stop());

  it('opens its parent’s files, from its steps and from its brief', async () => {
    await show({ args: { ...ARGS, prompt: 'Read [a.ts](src/a.ts).' }, messages: [step('s-1', 't-1')] });
    fireEvent.click(screen.getByTestId('steps'));
    fireEvent.click(screen.getByRole('link', { name: 'a.ts' }));
    expect(paths).toEqual(['/wt/parent/src/step.ts', '/wt/parent/src/a.ts']);
    expect(screen.getByTestId('steps').dataset.chat).toBe('parent');
  });

  it('opens the files a side chat shares with its parent', async () => {
    registerSideChat('side-1', 'parent');
    await show({ args: ARGS, messages: [step('s-1', 't-1')] }, true, 'side-1');
    fireEvent.click(screen.getByTestId('steps'));
    expect(paths).toEqual(['/wt/parent/src/step.ts']);
  });
});

it('opens the final failure in the workspace sub-agent transcript', async () => {
  world.call = {
    args: ARGS,
    result: 'Done',
    messages: [user('Review'), turnAssistant([bash('first', 'ls', failed), bash('last', 'pwd', failed)])],
  };
  render(
    <TurnFixture rootId="workspace-fixture" messages={[]}>
      {body()}
    </TurnFixture>,
  );
  await act(async () => undefined);
  expect(screen.getByTestId('chat-row-first-toggle')).toHaveAttribute('aria-expanded', 'false');
  expect(screen.getByTestId('chat-row-last-toggle')).toHaveAttribute('aria-expanded', 'true');
});

it('offers Retry after eviction and chat-tab close while saved steps remain mounted', async () => {
  controller.subagentHistory.page.mockResolvedValue({
    hasMore: false,
    updates: [
      { sessionUpdate: 'agent_message', messageId: 'nested-step', content: [{ type: 'text', text: 'Saved step' }] },
    ],
  });
  const props = { chatId: 'parent', messageId: 'm-1', toolCallId: 'nested', outcome: 'done' as const, messages: [] };
  const view = render(
    <TooltipProvider>
      <HistoricalAgentSteps {...props} nativeAgentId="native-inner" />
      <SubagentTabBody
        {...props}
        tabId="agent-nested"
        title="Saved nested agent"
        active
        savedNestedCall={{
          type: 'tool-call',
          toolCallId: 'nested',
          toolName: 'Agent',
          args: { prompt: 'Investigate the inner failure.' },
          argsText: '{"prompt":"Investigate the inner failure."}',
          providerMetadata: {
            mainframe: {
              subagentFact: {
                status: 'failed',
                summary: 'The inner task failed.',
                nativeAgentId: 'native-inner',
              },
            },
          },
        }}
      />
    </TooltipProvider>,
  );
  const key = historyKey('parent', 'nested');
  await waitFor(() => expect(useSubagentHistoryStore.getState().entries.get(key)?.loading).toBe(false));
  expect(controller.subagentHistory.page).toHaveBeenCalledExactlyOnceWith('native-inner', undefined);
  expect(screen.getByTestId('workspace-agent-status-nested')).toHaveTextContent(/failed/i);
  expect(screen.getByTestId('workspace-agent-brief-nested')).toHaveTextContent('Investigate the inner failure.');
  expect(screen.getByTestId('workspace-agent-result-nested')).toHaveTextContent('The inner task failed.');
  expect(controller.loadEarlierLive).not.toHaveBeenCalled();
  expect(screen.getAllByTestId('steps').map((steps) => steps.textContent)).toEqual(['nested-step', 'nested-step']);
  expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  expect(screen.getByTestId('workspace-agent-export')).toBeVisible();
  expect(screen.queryByTestId('workspace-agent-find')).toBeNull();

  await act(async () => {
    for (let index = 0; index < 64; index++) {
      await loadSubagentPage(historyKey('other', String(index)), async () => ({ hasMore: false, updates: [] }));
    }
  });
  expect(screen.getAllByRole('button', { name: 'Retry' })).toHaveLength(2);
  fireEvent.click(screen.getAllByRole('button', { name: 'Retry' })[0]!);
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull());

  view.rerender(<HistoricalAgentSteps {...props} />);
  const original = useLayoutStore.getState();
  try {
    act(() => {
      original.addRunTab({ id: 'chat-parent', kind: 'chat', chatId: 'parent', title: 'Parent' });
      const layout = useLayoutStore.getState();
      const pane = layout.run!.panes.find(({ tabs }) => tabs.some(({ id }) => id === 'chat-parent'))!;
      layout.closeRunTab(pane.id, 'chat-parent');
    });
    expect(screen.getByRole('button', { name: 'Retry' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull());
  } finally {
    useLayoutStore.setState(original);
    useSubagentHistoryStore.setState({ entries: new Map() });
  }
});

it('does not request any history when loading a layout with a legacy nested agent tab', async () => {
  const restored = restoreConversations(null, {
    dir: 'h',
    flex: [1],
    panes: [
      {
        id: 'pane',
        order: ['agent-nested'],
        active: 'agent-nested',
        tabs: [
          {
            id: 'agent-nested',
            kind: 'agent',
            chatId: 'parent',
            toolCallId: 'nested',
            title: 'Nested',
            savedNestedLocator: { parentNativeId: 'native-outer', nativeAgentId: 'native-inner' },
          },
        ],
      },
    ],
  });
  render(
    <TooltipProvider>
      {restored?.panes.flatMap(({ tabs }) =>
        tabs.map((tab) => (
          <SubagentTabBody
            key={tab.id}
            tabId={tab.id}
            chatId={tab.chatId!}
            toolCallId={tab.toolCallId!}
            title={tab.title}
            active
          />
        )),
      )}
    </TooltipProvider>,
  );
  await act(async () => undefined);
  expect(screen.queryByTestId('workspace-agent-nested')).toBeNull();
  expect(controller.subagentHistory.page).not.toHaveBeenCalled();
  expect(controller.loadEarlierLive).not.toHaveBeenCalled();
});
