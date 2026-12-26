import { ConversationMenuSlot } from '../ConversationMenu';
import {
  ARGS,
  RESULT,
  body,
  bg,
  controller,
  pageOf,
  set,
  settle,
  show,
  status,
  steps,
  windowWith,
  world,
} from './subagent-tab-body-fixture';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { HistoryAroundResult, SessionUpdate } from '@qlan-ro/mainframe-types';
import { expect, it } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { HistoricalAgentSteps } from '@/features/chat/messages/turn/HistoricalAgentSteps';
import { historyKey, loadSubagentPage } from '@/features/chat/messages/turn/subagent-history-store';
import { useLayoutStore } from '@/store/layout';
import { SubagentTabBody } from '../SubagentTabBody';

const { around: fetchCall } = controller.subagentHistory;
const brief = () => screen.getByTestId('workspace-agent-brief-call-1').textContent;
const result = () => screen.queryByTestId(RESULT)?.textContent ?? null;
const running = { runState: { type: 'running' } };

interface Shape {
  done?: boolean;
  /** The steps under the call, as the daemon returns them with `includeDescendants`. */
  steps?: string[];
  facts?: boolean;
  /** The card's row left earlier steps out (#467). */
  earlier?: boolean;
  title?: string;
  /** The daemon cut the oldest steps short. */
  more?: boolean;
  /** When the call's message was made. */
  at?: string;
}
/** The daemon's answer about a call below the parent's history floor. */
function around({ done, steps = ['s1', 's2'], facts, title = 'Agent', more, at, earlier }: Shape = {}) {
  const fact = { status: 'completed', summary: 'Found two races.', nativeAgentId: 'a1', title: 'Review the diff' };
  const item = (toolCallId: string, meta: object, rest: object) => ({
    sessionUpdate: 'tool_call_update',
    toolCallId,
    title: 'Read',
    status: 'completed',
    rawInput: {},
    _meta: { '_mainframe.dev': { created: true, ...meta } },
    ...rest,
  });
  const meta = {
    subagent: true,
    sourceToolCallId: 'call-1',
    ...(at && { timestamp: at }),
    ...(earlier && { subagentEarlierSteps: true }),
    ...(facts && { messageMeta: { subagentFacts: { 'call-1': fact } } }),
  };
  const call = item('item-1', meta, {
    title,
    status: done ? 'completed' : 'in_progress',
    rawInput: { description: 'Review the diff', prompt: 'Look for **races**.', subagent_type: 'reviewer' },
    ...(done && !facts && { content: [{ type: 'content', content: { type: 'text', text: 'Found two races.' } }] }),
  });
  const updates = [call, ...steps.map((id) => item(id, { parentToolCallId: 'item-1' }, {}))] as SessionUpdate[];
  return { updates, hasBefore: true, hasAfter: true, hasMoreDescendants: more } as HistoryAroundResult;
}

const FOUND = 'ResultFound two races.';
const OMITTED = 'Earlier steps are not shown.';
it.each([
  ['an agent of an earlier turn', { more: true }, [null, 's1,s2', null, OMITTED, 'reviewer', undefined]],
  ['one a step of which needs you', {}, ['needs you', 's1,s2', null, null, 'reviewer', undefined], 's2'],
  ['a finished one without facts', { done: true }, [null, 's1,s2', FOUND, null, 'reviewer', undefined]],
  ['a Codex one', { done: true, title: 'CollabAgent' }, [null, 's1,s2', FOUND, null, 'Codex agent', undefined]],
  [
    'a finished one with facts, its steps from its pages',
    { facts: true, more: true },
    [null, 'saved', FOUND, null, 'reviewer', 'a1'],
  ],
  [
    'a running one whose row brought its last steps alone, the rest from its pages (#467)',
    { earlier: true, steps: ['s3', 's4'] },
    [null, 'saved,s3,s4', null, null, 'reviewer', 'call-1'],
  ],
] as const)('reads a call below the history floor: %s', async (_, shape, shown, asking?: string) => {
  set({ ...running, interactions: { permissions: { r: { request: { toolUseId: asking } } } } });
  fetchCall.mockResolvedValue(around(shape as Shape));
  controller.subagentHistory.page.mockResolvedValue(pageOf('saved'));
  await show(null);
  const footer = screen.getByTestId('workspace-agent-footer-call-1');
  expect(footer).toHaveAccessibleName('Review the diff');
  expect(brief()).toBe('BriefLook for races.');
  const omitted = screen.queryByTestId('workspace-agent-steps-omitted-call-1')?.textContent ?? null;
  const kind = /Sub-agent · (reviewer|Codex agent)/.exec(footer.textContent)?.[1];
  const [paged] = (controller.subagentHistory.page.mock.calls[0] ?? []) as string[];
  expect([status(), steps(), result(), omitted, kind, paged]).toEqual(shown);
  expect(fetchCall).toHaveBeenCalledExactlyOnceWith('call-1');
  expect(controller.loadEarlierLive).not.toHaveBeenCalled();
});

it.each<[string, () => void, () => void, boolean?]>([
  ['the turn ends', () => set(running), () => set({ runState: { type: 'idle' } })],
  ['a boundary arrives', () => set({ compactionCount: 0 }), () => set({ compactionCount: 1 })],
  ['the transcript is reloaded', () => undefined, () => void (controller.historyGeneration += 1)],
  ['a task of its own appears', () => undefined, () => void (world.tasks = [bg()])],
  ['its task settles', () => void (world.tasks = [bg()]), () => void (world.tasks = [bg({ status: 'completed' })])],
  ['its tab comes to the front', () => undefined, () => undefined, false],
])('is fetched again when %s, and for nothing else', async (_, before, after, active = true) => {
  before();
  fetchCall.mockResolvedValue(around());
  const view = await show(null, active);
  view.rerender(body(active));
  await settle();
  expect(fetchCall).toHaveBeenCalledTimes(1);
  expect(result()).toBeNull();

  fetchCall.mockResolvedValue(around({ done: true, facts: true }));
  after();
  set({ backgroundTasks: {} });
  view.rerender(body());
  await settle();
  expect(fetchCall).toHaveBeenCalledTimes(2);
  expect(result()).toBe(FOUND);

  // A refresh that fails keeps what is shown.
  fetchCall.mockRejectedValue(new Error('daemon is away'));
  controller.historyGeneration += 1;
  view.rerender(body());
  await settle();
  expect(fetchCall).toHaveBeenCalledTimes(3);
  expect(result()).toBe(FOUND);
});

const LOADING = 'Loading the sub-agent…';
const ABSENT = 'Not in this transcript';
const away = () => Promise.reject(new Error('daemon is away'));
it.each([
  ['before the parent has loaded', LOADING, 0, 0, () => set({ loadState: { type: 'loading' } })],
  ['the daemon lacks', ABSENT, 1, 0, () => fetchCall.mockResolvedValue({ stale: true } as HistoryAroundResult)],
  ['the daemon could not read', 'daemon is away', 1, 0, () => fetchCall.mockImplementation(away)],
  ['an older daemon pages the parent back to', LOADING, 1, 1, () => undefined],
  ['an older daemon has no page left for', ABSENT, 1, 0, () => set({ historyWindow: { hasMore: false } })],
  ['an older daemon paged for in vain', ABSENT, 1, 1, () => controller.loadEarlierLive.mockResolvedValue(false)],
  [
    'an older daemon could not page to',
    'daemon is away',
    1,
    1,
    () => controller.loadEarlierLive.mockImplementation(away),
  ],
])('says of a call %s: %s', async (_, text, fetched, paged, arrange) => {
  arrange();
  await show(null);
  await waitFor(() =>
    expect(screen.getByRole(text === LOADING || text === ABSENT ? 'status' : 'alert')).toHaveTextContent(text),
  );
  expect(fetchCall.mock.calls).toEqual(Array(fetched).fill(['call-1']));
  expect(controller.loadEarlierLive.mock.calls).toEqual(Array(paged).fill(['call-1']));
});

it('reads the stream while the window holds the call, and keeps its last copy until its own has come', async () => {
  let answer!: (value: HistoryAroundResult) => void;
  fetchCall.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  set({ loadState: { type: 'loading' } });
  const view = await show(null);
  set({ loadState: { type: 'ready' } });
  world.messages = windowWith({ args: { prompt: 'Live brief.' } });
  view.rerender(body());
  await settle();
  expect(brief()).toBe('BriefLive brief.');
  expect(fetchCall).not.toHaveBeenCalled();

  world.messages = [];
  view.rerender(body());
  await settle();
  expect(brief()).toBe('BriefLive brief.');
  await act(async () => answer(around({ done: true })));
  expect(brief()).toBe('BriefLook for races.');
  expect(controller.loadEarlierLive).not.toHaveBeenCalled();
});

it('pages an older daemon’s parent back to a call that left the window', async () => {
  const view = await show({ args: { prompt: 'Live brief.' } });
  expect(controller.loadEarlierLive).not.toHaveBeenCalled();
  world.messages = [];
  view.rerender(body());
  await settle();
  expect(controller.loadEarlierLive).toHaveBeenCalledWith('call-1');
});

it('takes only the steps above the floor from its own copy of a context item, which the stream keeps current', async () => {
  const live = (ids: string[], over: object = {}) =>
    windowWith({
      args: ARGS,
      messages: [
        {
          id: 'item-1:transcript',
          role: 'assistant',
          metadata: { custom: { mainframe: { partKeys: ids.map((id) => `${id}#call`) } } },
          content: ids.map((id) => ({ type: 'tool-call', toolCallId: id, toolName: 'Read', args: {} })),
        } as never,
      ],
      ...over,
    });
  controller.isHistoryContext.mockReturnValue(true);
  fetchCall.mockResolvedValue(around({ done: true }));
  set(running);
  world.messages = live(['s2', 's3']);
  const view = await show(null);
  expect([status(), steps(), result()]).toEqual(['running', 's1,s2,s3', null]);

  world.messages = live(['s2', 's3', 's4'], { result: 'Live result.' });
  view.rerender(body());
  await settle();
  expect([status(), steps(), result()]).toEqual([null, 's1,s2,s3,s4', 'ResultLive result.']);
  expect(controller.loadEarlierLive).not.toHaveBeenCalled();
});

const EARLY = '2026-01-01T00:00:03Z';
const LATE = '2026-01-01T00:00:12Z';
it.each([
  ['runs when the whole chat is the run', null, undefined, 'running'],
  ['does not run when the run began after a message the window holds', 'held', LATE, null],
  ['runs when the run cannot be placed and the copy is of its time', 'gone', LATE, 'running'],
  ['does not run when the run cannot be placed and the copy is older', 'gone', EARLY, null],
  ['does not run when neither time is known', undefined, undefined, null],
])('a copy from outside the window %s', async (_, after, at, expected) => {
  world.messages = [{ id: 'held', role: 'user', content: [], metadata: { custom: {} } }];
  set({
    runState: { type: 'running', startedAtMs: Date.parse('2026-01-01T00:00:10Z') },
    run: after === undefined ? null : { after, confirmed: true },
  });
  fetchCall.mockResolvedValue(around({ at }));
  await show(null);
  expect(brief()).toBe('BriefLook for races.');
  expect(status()).toBe(expected);
});

it('shows a saved nested call from its own pages, and offers Retry once they are evicted or its chat’s tab closes', async () => {
  controller.subagentHistory.page.mockResolvedValue(pageOf('nested-step'));
  const props = { chatId: 'parent', messageId: 'm-1', toolCallId: 'nested', outcome: 'done' as const, messages: [] };
  const fact = { status: 'failed', summary: 'The inner task failed.', nativeAgentId: 'native-inner' };
  const view = render(
    <TooltipProvider>
      <ConversationMenuSlot tabId="agent-nested" />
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
          argsText: '',
          providerMetadata: { mainframe: { subagentFact: fact } },
        }}
      />
    </TooltipProvider>,
  );
  await settle();
  expect(controller.subagentHistory.page).toHaveBeenCalledExactlyOnceWith('native-inner', undefined);
  expect([fetchCall.mock.calls, controller.loadEarlierLive.mock.calls]).toEqual([[], []]);
  expect(screen.getByTestId('workspace-agent-status-nested')).toHaveTextContent('failed');
  expect(screen.getByTestId('workspace-agent-brief-nested')).toHaveTextContent('Investigate the inner failure.');
  expect(screen.getByTestId('workspace-agent-result-nested')).toHaveTextContent('The inner task failed.');
  expect(screen.getAllByTestId('steps').map((el) => el.textContent)).toEqual(['nested-step', 'nested-step']);
  fireEvent.keyDown(screen.getByTestId('workspace-actions-agent-nested'), { key: 'Enter' });
  expect(screen.getByTestId('workspace-agent-export')).toBeVisible();
  fireEvent.keyDown(screen.getByTestId('workspace-agent-export'), { key: 'Escape' });
  const retries = () => screen.queryAllByRole('button', { name: 'Retry' });
  expect(retries()).toHaveLength(0);

  await act(async () => {
    for (let index = 0; index < 64; index++)
      await loadSubagentPage(historyKey('other', String(index)), async () => ({ hasMore: false, updates: [] }));
  });
  expect(retries()).toHaveLength(2);
  fireEvent.click(retries()[0]!);
  await waitFor(() => expect(retries()).toHaveLength(0));

  view.rerender(<HistoricalAgentSteps {...props} />);
  const original = useLayoutStore.getState();
  act(() => {
    original.addRunTab({ id: 'chat-parent', kind: 'chat', chatId: 'parent', title: 'Parent' });
    const { run, closeRunTab } = useLayoutStore.getState();
    closeRunTab(run!.panes.find(({ tabs }) => tabs.some(({ id }) => id === 'chat-parent'))!.id, 'chat-parent');
  });
  expect(retries()).toHaveLength(1);
  fireEvent.click(retries()[0]!);
  await waitFor(() => expect(retries()).toHaveLength(0));
});
