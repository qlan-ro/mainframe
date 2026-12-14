import { act, fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { ActivityEntry } from '@/features/session-panel/activity-model';
import { useUiPrefs } from '@/store/ui-prefs';
import {
  cancelActivityJump,
  cancelDelegatedTask,
  entry,
  facade,
  jumpToActivitySource,
  mfToast,
  mockActivity,
  NOW,
  openSubagentTab,
  openTaskTab,
  renderStrip,
  rowIds,
  setGates,
  stopBackgroundTask,
  threads,
  turnStalled,
} from './activity-strip-test-harness';

const delegated = (over: Partial<NonNullable<ActivityEntry['delegated']>> = {}): Partial<ActivityEntry> => ({
  kind: 'delegated',
  delegated: { taskId: 't1', itemId: 'child-1', title: 'T', status: 'running', waiting: false, updatedAt: 0, ...over },
});
const asking = entry('asking', { ...delegated({ waiting: true }), state: 'needs-you', startedAt: NOW - 1_000 });
const queued = entry('queued', { ...delegated({ taskId: 't2', status: 'queued' }), state: 'queued' });
const task = (over: object = {}) => ({ task: { id: 'bg-1', kind: 'agent', ...over } as never });
const rowTexts = () => screen.getAllByRole('listitem').map((row) => row.textContent);
/** A request of `id` shows above the composer. */
const askedBy = (id: string) =>
  setGates({ entry: { requestId: 'req-1' }, from: { matches: (e: ActivityEntry) => e.id === id } });

describe('ActivityStrip', () => {
  it('shows a stalled turn without background activity', () => {
    turnStalled.mockReturnValue(true);
    renderStrip();
    expect(screen.getByTestId('composer-activity-stalled')).toHaveTextContent('No activity from Codex for 10 min');
  });

  it.each([
    ['only finished work and wake-ups', [entry('done', { state: 'completed' }), entry('w', { state: 'scheduled' })]],
    ['nothing but the item whose request shows above the composer', [asking]],
  ])('shows nothing with %s', (_name, entries) => {
    mockActivity.entries = entries;
    askedBy('asking');
    expect(renderStrip().container).toBeEmptyDOMElement();
  });

  it('lists what needs you, then running work newest first with its time, then queued work', () => {
    mockActivity.entries = [
      queued,
      entry('early', { startedAt: NOW - 65_000 }),
      entry('late', { startedAt: NOW - 2_000 }),
      asking,
    ];
    renderStrip();
    expect(rowTexts()).toEqual([
      'Title askingOpenneeds you',
      'Title late<1m',
      'Title early1m',
      'Title queuedStopqueued',
    ]);
    const row = screen.getByTestId('composer-activity-asking');
    expect(row).toHaveAttribute('data-needs-you', 'true');
    expect(within(row).getByTestId('composer-activity-open')).toHaveAttribute('tabindex', '-1');
    expect(within(row).getAllByRole('button', { name: 'Open Title asking' })).toHaveLength(1);
  });

  describe('Open', () => {
    const source = { messageId: 'm1', toolCallId: 'call-1' };
    const subagentTab = [{ chatId: 'chat-1', ...source, title: 'Title run' }, { focus: true }];
    const nothing = { task: [], subagent: [], jump: [] };
    it.each([
      ['a delegated task', delegated(), [], { ...nothing, task: [[threads, 'child-1', { focus: true }]] }],
      ['a sub-agent', { source }, [], { ...nothing, subagent: [subagentTab] }],
      ['a sub-agent that needs you', { source }, ['call-1'], { ...nothing, subagent: [subagentTab] }],
      ['a command', { kind: 'command' as const, source }, [], { ...nothing, jump: [['chat-1', source]] }],
    ])('on %s shows its work, once no earlier jump can move the transcript', (_name, overrides, calls, opened) => {
      mockActivity.entries = [entry('run', overrides)];
      setGates(undefined, new Set<string>(calls));
      renderStrip();
      const button = calls.length ? 'composer-activity-open' : 'composer-activity-row-open';
      fireEvent.click(screen.getByTestId(button));
      const spies = [openTaskTab, openSubagentTab, jumpToActivitySource];
      const [tasks, subagents, jumps] = spies.map((spy) => spy.mock.calls);
      expect({ task: tasks, subagent: subagents, jump: jumps }).toEqual(opened);
      expect(cancelActivityJump).toHaveBeenCalledBefore(spies.find((spy) => spy.mock.calls.length > 0)!);
    });

    it('works from the keyboard on a folded row', async () => {
      const user = userEvent.setup();
      useUiPrefs.setState({ activityStripCollapsed: true });
      mockActivity.entries = [entry('sub', { source }), entry('other')];
      renderStrip();
      await user.tab();
      expect(screen.getByRole('button', { name: 'Open Title sub' })).toHaveFocus();
      await user.keyboard('{Enter}');
      expect(openSubagentTab).toHaveBeenCalledTimes(1);
      await user.keyboard(' ');
      expect(openSubagentTab).toHaveBeenCalledTimes(2);
    });

    it.each([
      [
        'the history does not hold it',
        async () => 'missing',
        ['“Title run” started before the history shown here'],
        [],
      ],
      ['something else replaced the jump', async () => 'superseded', [], []],
      [
        'the history could not be loaded',
        async () => Promise.reject(new Error('offline')),
        [],
        ['Could not load the message', { description: 'offline' }],
      ],
    ])('reports a failed jump only: %s', async (_name, outcome, info, error) => {
      jumpToActivitySource.mockImplementationOnce(outcome);
      mockActivity.entries = [entry('run', { kind: 'command', source })];
      renderStrip();
      fireEvent.click(screen.getByRole('button', { name: 'Open Title run' }));
      await act(async () => {});
      expect([mfToast.info.mock.calls.flat(), mfToast.error.mock.calls.flat()]).toEqual([info, error]);
    });
  });

  describe('Stop', () => {
    it('is sent once until it takes effect, and keeps the button’s focus', async () => {
      mockActivity.entries = [entry('a', task())];
      renderStrip();
      const stop = screen.getByRole('button', { name: 'Stop Title a' });
      stop.focus();
      fireEvent.click(stop);
      await act(async () => {});
      fireEvent.click(stop);
      expect(facade.cancels()).toEqual([
        { method: 'tool_call/cancel', params: { sessionId: 'chat-1', toolCallId: 'task:bg-1' } },
      ]);
      expect(stopBackgroundTask).not.toHaveBeenCalled();
      expect(stop).toHaveAttribute('aria-disabled', 'true');
      expect(stop).toHaveAccessibleName('Stopping Title a');
      expect(stop).toHaveFocus();
    });

    it('cancels a delegated task without opening it, also one with no chat to open yet', async () => {
      const user = userEvent.setup();
      mockActivity.entries = [
        entry('pending', { ...delegated({ taskId: 't2', itemId: '' }), startedAt: NOW }),
        entry('child', delegated()),
      ];
      renderStrip();
      expect(screen.queryByRole('button', { name: 'Open Title pending' })).toBeNull();
      await user.tab();
      expect(screen.getByRole('button', { name: 'Stop Title pending' })).toHaveFocus();
      await user.keyboard('{Enter}');
      await user.click(screen.getByRole('button', { name: 'Stop Title child' }));
      expect(cancelDelegatedTask.mock.calls).toEqual([
        ['chat-1', 't2'],
        ['chat-1', 't1'],
      ]);
      expect(openTaskTab).not.toHaveBeenCalled();
    });

    it.each([
      ['a recovered task', 'claude', task({ recovered: true })],
      ['a task on an adapter that cannot stop one', 'codex', task()],
    ])('is not offered for %s', (_name, adapterId, overrides) => {
      mockActivity.adapterId = adapterId;
      mockActivity.entries = [entry('a', overrides)];
      renderStrip();
      expect(rowTexts()).toEqual(['Title a<1m']);
    });
  });

  describe('fold', () => {
    it('folds to the first row, also the next time, until it is unfolded', () => {
      mockActivity.entries = [entry('a'), entry('b', { startedAt: NOW - 1_000 }), entry('c', { startedAt: NOW })];
      const all = ['composer-activity-c', 'composer-activity-b', 'composer-activity-a'];
      const view = renderStrip();
      expect(rowIds()).toEqual(all);
      const toggle = screen.getByRole('button', { name: 'Collapse to one row', expanded: true });
      expect(screen.getByTestId('composer-activity-c')).toContainElement(toggle);

      fireEvent.click(toggle);
      expect(rowTexts()).toEqual(['Title c+2<1m']);
      view.unmount();
      renderStrip();
      expect(rowIds()).toEqual(['composer-activity-c']);

      fireEvent.click(screen.getByRole('button', { name: 'Show all 3 ongoing items', expanded: false }));
      expect(rowIds()).toEqual(all);
      expect(useUiPrefs.getState().activityStripCollapsed).toBe(false);
    });

    it('leaves a lone item one row with no control, even when folded', () => {
      useUiPrefs.setState({ activityStripCollapsed: true });
      mockActivity.entries = [entry('only')];
      renderStrip();
      expect(rowTexts()).toEqual(['Title only<1m']);
      expect(screen.queryByTestId('composer-activity-toggle')).toBeNull();
    });
  });

  describe('while a request shows above the composer', () => {
    it.each([
      [
        'the rest',
        'other',
        [entry('a'), entry('b'), asking, queued],
        'Also ongoing2 running·1 more needs you',
        '4 ongoing items',
      ],
      [
        'no item that is asking',
        'asking',
        [entry('a'), entry('b'), asking],
        'Also ongoing2 running',
        '2 ongoing items',
      ],
      ['only queued work', 'other', [queued], 'Also ongoing · 1 queued', '1 ongoing item'],
    ])('steps back to one line: %s', (_name, asker, entries, summary, shows) => {
      mockActivity.entries = entries;
      askedBy(asker);
      renderStrip();
      expect(rowTexts()).toEqual([summary]);
      expect(screen.getByRole('button', { name: `Show ${shows}` })).toBeInTheDocument();
    });

    it('unfolds the list for this request and folds it back, apart from the remembered fold', () => {
      mockActivity.entries = [entry('a'), entry('b'), asking];
      askedBy('other');
      renderStrip();
      fireEvent.click(screen.getByRole('button', { name: 'Show 3 ongoing items' }));
      expect(rowIds()).toEqual(['composer-activity-asking', 'composer-activity-a', 'composer-activity-b']);
      expect(useUiPrefs.getState().activityStripCollapsed).toBe(false);
      fireEvent.click(screen.getByRole('button', { name: 'Collapse to one line' }));
      expect(rowIds()).toEqual(['composer-activity-summary']);
    });
  });
});
