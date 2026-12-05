import { describe, it, expect, vi } from 'vitest';
import { render, renderHook, screen, act, fireEvent } from '@testing-library/react';
import {
  ARGS,
  RECEIPT,
  REPORT,
  RESULT,
  RunPane,
  RunTab,
  STOP,
  TooltipProvider,
  WorkspaceTabPill,
  bg,
  controller,
  event,
  shortcutAction,
  show,
  status,
  step,
  useLayoutStore,
  useMountedConversations,
  useShortcutAction,
  world,
} from './subagent-tab-body-fixture';

// The plain scroller hit-tests the reader anchor when older rows load in jsdom.
document.elementFromPoint ??= () => null;

describe('what it shows', () => {
  it('names the agent, its kind and model, and draws its brief, steps and result', async () => {
    await show({ args: ARGS, result: 'No races found.', messages: [step('s-1', 't-1'), step('s-2', 't-2')] });

    const header = screen.getByTestId('workspace-agent-header-call-1');
    expect(header).toHaveTextContent('Review the diff');
    expect(header).toHaveTextContent('Sub-agent · code-reviewer · sonnet');
    expect(screen.getByTestId('workspace-agent-brief-call-1')).toHaveTextContent('Look for races.');
    expect(screen.getByTestId('steps')).toHaveTextContent('s-1,s-2');
    expect(screen.getByTestId('workspace-agent-result-call-1')).toHaveTextContent('No races found.');
  });

  it('scrolls by keyboard: its content is a named region that can take the focus', async () => {
    await show({ args: ARGS, result: 'ok' });
    const region = screen.getByRole('region', { name: 'Review the diff' });
    expect(region).toHaveAttribute('data-conversation-scroller');
    act(() => region.focus());
    expect(region).toHaveFocus();
  });

  it('has no composer', async () => {
    await show({ args: ARGS, result: 'ok' });
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('holds its parent’s controller without taking its composer', async () => {
    const view = await show({ args: ARGS });
    expect(useMountedConversations.getState().held.has('parent')).toBe(true);
    expect(useMountedConversations.getState().composing.has('parent')).toBe(false);
    view.unmount();
    expect(useMountedConversations.getState().held.has('parent')).toBe(false);
  });
});

describe('Shortcuts', () => {
  it('leaves Find with the chat column and keeps Stop on the agent button', async () => {
    world.tasks = [bg()];
    const find = vi.fn();
    const stopSession = vi.fn();
    renderHook(() => {
      useShortcutAction('chat.find', find);
      useShortcutAction('chat.stop', stopSession);
    });
    await show({ args: ARGS, result: 'Async agent launched' });
    const button = screen.getByTestId(STOP);
    act(() => button.focus());
    act(() => shortcutAction('chat.find')?.(0));
    act(() => shortcutAction('chat.stop')?.(0));
    expect(find).toHaveBeenCalledOnce();
    expect(stopSession).not.toHaveBeenCalled();
    expect(world.stop).not.toHaveBeenCalled();
    fireEvent.click(button);
    expect(world.stop).toHaveBeenCalledWith('parent', 'bg-1');
  });

  it('keeps session Stop inactive while the Agent tab pill has focus', async () => {
    const original = useLayoutStore.getState();
    const tab: RunTab = { id: 'agent-tab', kind: 'agent', chatId: 'parent', toolCallId: 'call-1', title: 'Reviewer' };
    const pane: RunPane = { id: 'pane-1', tabs: [tab], active: tab.id };
    useLayoutStore.setState({ run: { dir: 'v', flex: [1], panes: [pane] } });
    const stopSession = vi.fn();
    renderHook(() => useShortcutAction('chat.stop', stopSession));
    try {
      await show({ args: ARGS, result: 'ok' });
      render(
        <TooltipProvider>
          <WorkspaceTabPill pane={pane} tab={tab} configs={[]} scopeStatuses={{}} onStop={vi.fn()} />
        </TooltipProvider>,
      );
      const pill = screen.getByTestId('workspace-tab-agent-tab');
      act(() => pill.focus());
      expect(document.activeElement).toBe(pill);
      act(() => shortcutAction('chat.stop')?.(0));
      expect(stopSession).not.toHaveBeenCalled();
    } finally {
      useLayoutStore.setState(original);
    }
  });
});

describe('status', () => {
  it.each([
    ['running', { args: ARGS }, true],
    [null, { args: ARGS }, false],
    [null, { args: ARGS, result: 'ok' }, true],
    ['failed', { args: ARGS, result: 'boom', isError: true }, false],
    ['stopped', { args: ARGS, providerMetadata: { mainframe: { acpStatus: 'cancelled' } } }, true],
  ] as const)('is %s', async (expected, call, running) => {
    world.running = running;
    await show(call);
    expect(status()).toBe(expected);
  });

  it('is running while another call waits for an answer, and until a cancelled turn has ended', async () => {
    world.permissions = { req: { request: { toolUseId: 'elsewhere' } } };
    world.runState = 'cancelling';
    await show({ args: ARGS });
    expect(status()).toBe('running');
  });

  it('needs you while one of its own calls waits for an answer', async () => {
    world.permissions = { req: { request: { toolUseId: 't-2' } } };
    await show({ args: ARGS, messages: [step('s-1', 't-1'), step('s-2', 't-2')] });
    expect(status()).toBe('needs you');
  });

  it('opens the resumed agent sidechain and waits for its report', async () => {
    controller.subagentHistory.page.mockClear().mockResolvedValueOnce({
      hasMore: false,
      updates: [
        {
          sessionUpdate: 'agent_message',
          messageId: 'resumed-step',
          content: [{ type: 'text', text: 'Resumed step' }],
        },
      ],
    });
    world.tasks = [bg({ summary: 'Provisional' })];
    const result = JSON.stringify({ success: true, resumedAgentId: 'agent-fixture' });
    const view = await show({ args: {}, result });
    expect(controller.subagentHistory.page).toHaveBeenCalledWith('agent-fixture', undefined);
    expect(screen.getByTestId('steps')).toHaveTextContent('resumed-step');
    expect(status()).toBe('running');
    expect(screen.queryByTestId(RESULT)).toBeNull();
    world.tasks = [bg({ status: 'completed', summary: 'Final report' })];
    await event(view);
    expect(screen.getByTestId(RESULT)).toHaveTextContent('Final report');
  });

  it('keeps live steps when a restored background agent needs permission', async () => {
    world.tasks = [bg()];
    const call = {
      args: { ...ARGS, run_in_background: true },
      result: RECEIPT,
      providerMetadata: { mainframe: { subagentFact: { status: 'unknown' } } },
      messages: [step('live-step', 'permission-tool')],
    };
    const view = await show(call);
    expect(status()).toBe('running');
    world.permissions = { req: { request: { toolUseId: 'permission-tool' } } };
    await event(view);
    expect(status()).toBe('needs you');
    expect(screen.getByTestId('steps')).toHaveTextContent('live-step');
  });

  it.each([
    ['completed', null],
    ['failed', 'failed'],
    ['stopped', 'stopped'],
    ['running', 'running'],
  ] as const)('of a foreground call with an answer and a %s record is %s', async (record, expected) => {
    world.tasks = [bg({ status: record, summary: 'Summary.' })];
    await show({ args: ARGS, result: 'No races found.' });
    expect(status()).toBe(expected);
    expect(screen.getByTestId(RESULT)).toHaveTextContent('No races found.');
    expect(screen.queryByTestId(REPORT)).toBeNull();
  });

  it('counts the agents running', async () => {
    world.tasks = [bg(), bg({ id: 'bg-2' }), bg({ id: 'bg-3', status: 'completed' })];
    await show({ args: ARGS, toolName: 'CollabAgent' });
    expect(status()).toBe('2 running');
  });

  it('is not running once the list has a closed agent, though its call has no result', async () => {
    world.running = true;
    world.tasks = [bg({ status: 'completed' })];
    await show({ args: ARGS, toolName: 'CollabAgent' });
    expect(status()).toBeNull();
  });

  it('takes no word from another call’s task', async () => {
    world.tasks = [bg({ toolUseId: 'call-2' })];
    await show({ args: ARGS, result: 'No races found.' });
    expect(status()).toBeNull();
  });
});
