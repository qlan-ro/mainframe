/** SubagentTabBody — a sub-agent in a workspace tab (W8): what it shows of a call in the parent's window, and its Stop. */
import {
  ARGS,
  REPORT,
  RESULT,
  STOP,
  bg,
  body,
  controller,
  event,
  facade,
  pageOf,
  set,
  settle,
  show,
  status,
  step,
  steps,
  windowWith,
  world,
} from './subagent-tab-body-fixture';
import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ConnectionStatusProvider } from '@/app/ConnectionStatusContext';
import { TooltipProvider } from '@/components/ui/tooltip';
import { assistant, bash, failed, TurnFixture, user } from '@/features/chat/messages/turn/__tests__/fixtures';
import { registerSideChat } from '@/features/side-chat/side-chat-ids';
import { shortcutAction, useShortcutAction } from '@/features/shortcuts/action-store';
import { WorkspaceTabPill } from '@/layout/WorkspaceTabPill';
import type { RunTab } from '@/store/run-pane';
import { onSurfaceIntent } from '@/store/surface-intents';
import { useUiPrefs } from '@/store/ui-prefs';
import { childOf } from '@/features/session-panel/__tests__/task-stop-kit';
import { useMountedConversations } from '../mounted-conversations';

const RECEIPT = 'Async agent launched successfully.\nagentId: a1';
const MARKED = '# Not a heading\n\n**not bold** <b>not HTML</b>\n  [no link](src/a.ts)';

afterEach(() => useUiPrefs.setState({ transcriptScroller: 'plain' }));

it.each([
  ['plain', 'owned, following: false'],
  ['virtualized', 'none'],
] as const)(
  'draws the agent, its brief, steps and answer in its own scroller, on the %s list',
  async (list, scroll) => {
    useUiPrefs.setState({ transcriptScroller: list });
    const result = '**Bold** <b>tag</b>\n\n- one\n- two';
    const view = await show({ args: ARGS, result, messages: [step('s-1', 't-1'), step('s-2', 't-2')] });

    const footer = screen.getByTestId('workspace-agent-footer-call-1');
    expect(footer).toHaveAccessibleName('Review the diff');
    expect(footer).toHaveTextContent('Sub-agent · code-reviewer · sonnet');
    const region = screen.getByRole('region', { name: 'Review the diff' });
    expect(region).toHaveAttribute('data-conversation-scroller');
    act(() => region.focus());
    expect(region).toHaveFocus();
    expect(within(region).getByTestId('workspace-agent-brief-call-1')).toHaveTextContent('Look for races.');
    expect(within(region).getByTestId('steps')).toHaveAttribute('data-scroll', scroll);
    expect(steps()).toBe('t-1,t-2');
    // An answer is the Markdown it is, and no HTML.
    const answer = within(region).getByTestId(RESULT);
    expect(answer.querySelector('strong')).toHaveTextContent('Bold');
    expect(answer.querySelectorAll('li')).toHaveLength(2);
    expect(answer.querySelector('b')).toBeNull();

    // It reads its parent's chat without taking its composer.
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(useMountedConversations.getState().held.has('parent')).toBe(true);
    expect(useMountedConversations.getState().composing.has('parent')).toBe(false);
    view.unmount();
    expect(useMountedConversations.getState().held.has('parent')).toBe(false);
  },
);

it('reads the task list only in front, and says running only over the connection it came on', async () => {
  const at = (state: 'connected' | 'reconnecting', active = true) => (
    <ConnectionStatusProvider value={{ state, daemonStatus: '' } as never}>{body(active)}</ConnectionStatusProvider>
  );
  world.messages = windowWith({ args: ARGS, result: RECEIPT });
  world.tasks = [bg()];
  const view = render(at('connected', false));
  set({ backgroundTasks: {} });
  view.rerender(at('connected', false));
  await settle();
  expect(world.list).not.toHaveBeenCalled();
  view.rerender(at('connected'));
  await settle();
  expect(world.list).toHaveBeenCalledExactlyOnceWith('parent');
  expect(status()).toBe('running');

  const away = () => {
    expect(status()).toBeNull();
    expect(screen.queryByTestId(STOP)).toBeNull();
    expect(screen.getByTestId(RESULT)).toHaveTextContent('agentId: a1');
  };
  view.rerender(at('reconnecting'));
  away();
  world.listing = 'refused';
  view.rerender(at('connected'));
  away();
  await settle();
  away();
  world.listing = 'answered';
  await waitFor(() => expect(status()).toBe('running'), { timeout: 3_000 });
  expect(screen.getByTestId(STOP)).toBeVisible();
});

it('asks once for the Stop of its own task, however often the list is read again', async () => {
  world.tasks = [bg({ id: 'bg-0', toolUseId: 'call-2' }), bg()];
  const view = await show({ args: ARGS, result: RECEIPT });
  expect(status()).toBe('running');
  fireEvent.click(screen.getByTestId(STOP));
  for (const listing of ['answered', 'refused', 'pending'] as const) {
    world.listing = listing;
    await event(view);
    expect(screen.getByTestId(STOP)).toHaveAttribute('aria-busy', 'true');
    fireEvent.click(screen.getByTestId(STOP));
  }
  expect(facade.cancels()).toEqual([{ method: 'session/cancel', params: { sessionId: childOf('parent', 'call-1') } }]);
  expect(world.stop).not.toHaveBeenCalled();
});

it('keeps the session’s Stop away from its button and its pill, and leaves Find with the chat column', async () => {
  const find = vi.fn();
  const stopSession = vi.fn();
  renderHook(() => {
    useShortcutAction('chat.find', find);
    useShortcutAction('chat.stop', stopSession);
  });
  world.tasks = [bg()];
  await show({ args: ARGS, result: RECEIPT });
  const tab: RunTab = { id: 'agent-tab', kind: 'agent', chatId: 'parent', toolCallId: 'call-1', title: 'Reviewer' };
  const pane = { id: 'pane-1', tabs: [tab], active: tab.id };
  render(
    <TooltipProvider>
      <WorkspaceTabPill pane={pane} tab={tab} configs={[]} scopeStatuses={{}} onStop={vi.fn()} />
    </TooltipProvider>,
  );
  for (const element of [screen.getByTestId(STOP), screen.getByTestId('workspace-tab-agent-tab')]) {
    act(() => element.focus());
    expect(element).toHaveFocus();
    act(() => shortcutAction('chat.stop')?.(0));
  }
  expect(stopSession).not.toHaveBeenCalled();
  expect(facade.cancels()).toEqual([]);
  expect(world.stop).not.toHaveBeenCalled();
  act(() => shortcutAction('chat.find')?.(0));
  expect(find).toHaveBeenCalledOnce();
});

const launched = { args: { ...ARGS, run_in_background: true } };
it.each([
  ['an error', { args: ARGS, isError: true }, 'answered', 'failed'],
  ['an agent that could not be launched', { ...launched, isError: true }, 'refused', 'failed'],
  ['a launch', launched, 'answered', null],
  ['a launch before the list answers', launched, 'pending', null],
  ['a launch while the list is refused', launched, 'refused', null],
] as const)('shows as text, not as Markdown or HTML, the result of %s', async (_, call, listing, expected) => {
  world.listing = listing;
  await show({ ...call, result: MARKED });
  const text = screen.getByTestId(RESULT).querySelector('p')!;
  expect(text.textContent).toBe(MARKED);
  expect(text.childElementCount).toBe(0);
  expect(text).toHaveClass('whitespace-pre-wrap');
  expect(status()).toBe(expected);
});

it('shows below a launch receipt its task’s summary as text, then each Codex agent’s final answer as Markdown', async () => {
  const source = (thread: string) => ({
    presentation: {
      turnId: JSON.stringify([thread, 't']),
      state: 'completed',
      phase: 'final_answer',
      parentToolUseId: 'call-1',
    },
  });
  const answers = {
    ...step('answers', ''),
    content: ['Answer **a**.', 'Answer b.'].map((text) => ({ type: 'text' as const, text })),
    metadata: { custom: { mainframe: { partSources: { 0: [source('a')], 1: [source('b')] } } } },
  } as never;
  world.tasks = [bg({ status: 'completed', summary: MARKED })];
  await show({ ...launched, toolName: 'CollabAgent', result: RECEIPT, messages: [answers] });

  const reports = screen.getAllByTestId(REPORT);
  expect(reports.map((el) => el.textContent)).toEqual([
    `Task summary${MARKED}`,
    'Final answerAnswer a.',
    'Final answerAnswer b.',
  ]);
  expect(reports[1]!.querySelector('strong')).toHaveTextContent('a');
  expect(screen.getByTestId(RESULT).compareDocumentPosition(reports[0]!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  expect(status()).toBeNull();
});

it('shows no section with nothing to show', async () => {
  world.tasks = [bg({ status: 'completed', summary: '' })];
  await show({ args: ARGS, result: '\n' });
  expect(screen.queryByTestId(RESULT)).toBeNull();
  expect(screen.queryByTestId(REPORT)).toBeNull();
  expect(screen.queryByText(/no result/i)).toBeNull();
});

it('opens a resumed agent’s own steps, and shows no report of it until it ends', async () => {
  controller.subagentHistory.page.mockResolvedValueOnce(pageOf('resumed-step'));
  world.tasks = [bg({ summary: 'Provisional' })];
  const view = await show({ args: {}, result: JSON.stringify({ success: true, resumedAgentId: 'agent-fixture' }) });
  expect(controller.subagentHistory.page).toHaveBeenCalledWith('agent-fixture', undefined);
  expect(steps()).toBe('resumed-step');
  expect(status()).toBe('running');
  expect(screen.queryByTestId(RESULT)).toBeNull();
  expect(screen.queryByTestId(REPORT)).toBeNull();
  world.tasks = [bg({ status: 'completed', summary: 'Final report' })];
  await event(view);
  expect(screen.getByTestId(RESULT)).toHaveTextContent('Final report');
  expect(screen.queryByTestId(REPORT)).toBeNull();
});

it('keeps live steps when a restored background agent needs permission', async () => {
  world.tasks = [bg()];
  const view = await show({
    ...launched,
    result: RECEIPT,
    providerMetadata: { mainframe: { subagentFact: { status: 'unknown' } } },
    messages: [step('live-step', 'permission-tool')],
  });
  expect(status()).toBe('running');
  set({ interactions: { permissions: { req: { request: { toolUseId: 'permission-tool' } } } } });
  await event(view);
  expect(status()).toBe('needs you');
  expect(steps()).toBe('permission-tool');
});

it.each(['parent', 'side-1'])('opens the files of %s’s own worktree from its steps and its brief', async (chatId) => {
  registerSideChat('side-1', 'parent');
  const paths: string[] = [];
  const stop = onSurfaceIntent((intent) => intent.type === 'open-file' && paths.push(intent.path));
  const args = { ...ARGS, prompt: 'Read [a.ts](src/a.ts).' };
  await show({ args, messages: [step('s-1', 't-1')] }, true, chatId);
  fireEvent.click(screen.getByTestId('steps'));
  fireEvent.click(screen.getByRole('link', { name: 'a.ts' }));
  stop();
  expect(paths).toEqual(['/wt/parent/src/step.ts', '/wt/parent/src/a.ts']);
  expect(screen.getByTestId('steps').dataset.chat).toBe(chatId);
});

it('opens the final failure of a finished agent’s steps', async () => {
  world.realSteps = true;
  const messages = [user('Review'), assistant([bash('first', 'ls', failed), bash('last', 'pwd', failed)])];
  world.messages = windowWith({ args: ARGS, result: 'Done', messages });
  render(
    <TurnFixture rootId="workspace-fixture" messages={[]}>
      {body()}
    </TurnFixture>,
  );
  await settle();
  expect(screen.getByTestId('chat-row-first-toggle')).toHaveAttribute('aria-expanded', 'false');
  expect(screen.getByTestId('chat-row-last-toggle')).toHaveAttribute('aria-expanded', 'true');
});
