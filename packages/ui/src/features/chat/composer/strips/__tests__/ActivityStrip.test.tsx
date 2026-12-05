import { describe, it, expect } from 'vitest';
import { act, fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useUiPrefs } from '@/store/ui-prefs';
import {
  cancelDelegatedTask,
  stopBackgroundTask,
  mfToast,
  NOW,
  entry,
  mockActivity,
  renderStrip,
  rowIds,
  setGates,
  threads,
  openTaskTab,
  openSubagentTab,
  jumpToActivitySource,
  cancelActivityJump,
  turnStalled,
} from './activity-strip-test-harness';
import { taskEntries } from '@/features/session-panel/activity-model';

describe('ActivityStrip — rows', () => {
  it('shows a stalled turn without background activity', () => {
    turnStalled.mockReturnValue(true);
    renderStrip();
    expect(screen.getByTestId('composer-activity-stalled')).toHaveTextContent('No activity from Codex for 10 min');
  });

  it('renders nothing with no ongoing work', () => {
    const { container } = renderStrip();

    expect(container).toBeEmptyDOMElement();
  });

  it('renders nothing when only finished work and wake-ups exist', () => {
    mockActivity.entries = [
      entry('done', { state: 'completed' }),
      entry('wake', { kind: 'scheduled', state: 'scheduled' }),
    ];

    const { container } = renderStrip();

    expect(container).toBeEmptyDOMElement();
  });

  it('lists running items newest first, with elapsed time', () => {
    mockActivity.entries = [entry('late', { startedAt: NOW - 2_000 }), entry('early', { startedAt: NOW - 65_000 })];

    renderStrip();

    expect(rowIds()).toEqual(['composer-activity-late', 'composer-activity-early']);
    expect(screen.getByTestId('composer-activity-early')).toHaveTextContent('Title early');
    expect(screen.getByTestId('composer-activity-early')).toHaveTextContent('1m');
  });

  it('puts an item that needs the user first, with "needs you" and Open instead of a timer', () => {
    mockActivity.entries = [
      entry('busy', { startedAt: NOW - 90_000 }),
      entry('asking', {
        startedAt: NOW - 1_000,
        state: 'needs-you',
        delegated: { taskId: 't1', itemId: 'child-1', title: 'Asking', status: 'running', waiting: true, updatedAt: 0 },
      }),
    ];

    renderStrip();

    expect(rowIds()).toEqual(['composer-activity-asking', 'composer-activity-busy']);
    const asking = screen.getByTestId('composer-activity-asking');
    expect(asking).toHaveAttribute('data-needs-you', 'true');
    expect(asking).toHaveTextContent('needs you');
    const open = within(asking).getByTestId('composer-activity-open');
    expect(open).toHaveTextContent('Open');
    expect(open).toHaveAttribute('tabindex', '-1');
    expect(within(asking).getAllByRole('button', { name: 'Open Title asking' })).toHaveLength(1);
  });

  it('shows a queued delegated task as "queued", with no timer', () => {
    mockActivity.entries = [
      entry('line', {
        state: 'queued',
        delegated: { taskId: 't1', itemId: 'c', title: 'T', status: 'queued', waiting: false, updatedAt: 0 },
      }),
    ];

    renderStrip();

    expect(screen.getByTestId('composer-activity-line')).toHaveTextContent('queued');
  });

  it.each(['click', '{Enter}', ' '])('opens a collapsed running sub-agent with %s', async (input) => {
    const user = userEvent.setup();
    useUiPrefs.setState({ activityStripCollapsed: true });
    mockActivity.entries = [entry('sub', { source: { messageId: 'm1', toolCallId: 'call-1' } }), entry('other')];
    renderStrip();

    const row = screen.getByRole('button', { name: 'Open Title sub' });
    if (input === 'click') {
      await user.click(row);
    } else {
      await user.tab();
      expect(row).toHaveFocus();
      await user.keyboard(input);
    }
    expect(openSubagentTab).toHaveBeenCalledExactlyOnceWith(
      { chatId: 'chat-1', toolCallId: 'call-1', messageId: 'm1', title: 'Title sub' },
      { focus: true },
    );
  });

  it('opens a running delegated task from the row and keeps Stop separate', async () => {
    const user = userEvent.setup();
    mockActivity.entries = [
      entry('child', {
        delegated: { taskId: 't1', itemId: 'child-1', title: 'Child', status: 'running', waiting: false, updatedAt: 0 },
      }),
    ];
    renderStrip();

    await user.click(screen.getByRole('button', { name: 'Stop Title child' }));
    expect(cancelDelegatedTask).toHaveBeenCalledExactlyOnceWith('chat-1', 't1');
    expect(openTaskTab).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Open Title child' }));
    expect(openTaskTab).toHaveBeenCalledExactlyOnceWith(threads, 'child-1', { focus: true });
  });

  it('keeps Stop reachable when a delegated task has no open target', async () => {
    const user = userEvent.setup();
    mockActivity.entries = [
      entry('pending', {
        kind: 'delegated',
        delegated: { taskId: 't1', itemId: '', title: 'Pending', status: 'running', waiting: false, updatedAt: 0 },
      }),
    ];
    renderStrip();

    expect(screen.queryByRole('button', { name: 'Open Title pending' })).toBeNull();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Stop Title pending' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(cancelDelegatedTask).toHaveBeenCalledExactlyOnceWith('chat-1', 't1');
  });

  it('Open on a delegated task opens its chat in the workspace, and hands it the keyboard', () => {
    mockActivity.entries = [
      entry('asking', {
        state: 'needs-you',
        delegated: { taskId: 't1', itemId: 'child-1', title: 'A', status: 'running', waiting: true, updatedAt: 0 },
      }),
    ];
    renderStrip();

    fireEvent.click(screen.getByTestId('composer-activity-open'));

    expect(openTaskTab).toHaveBeenCalledExactlyOnceWith(threads, 'child-1', { focus: true });
    // A jump still on its way would move the transcript behind it.
    expect(cancelActivityJump).toHaveBeenCalledBefore(openTaskTab);
  });

  it('Open on a sub-agent opens its tab, and hands it the keyboard', () => {
    mockActivity.entries = [entry('sub', { source: { messageId: 'm1', toolCallId: 'call-1' }, title: 'Sub' })];
    setGates(undefined, new Set(['call-1']));
    renderStrip();

    fireEvent.click(screen.getByTestId('composer-activity-open'));

    expect(openSubagentTab).toHaveBeenCalledExactlyOnceWith(
      { chatId: 'chat-1', toolCallId: 'call-1', messageId: 'm1', title: 'Sub' },
      { focus: true },
    );
    expect(jumpToActivitySource).not.toHaveBeenCalled();
  });

  it('Open on a running command jumps to its place in the transcript', () => {
    mockActivity.entries = [entry('run', { kind: 'command', source: { toolCallId: 'call-1' } })];
    renderStrip();

    fireEvent.click(screen.getByRole('button', { name: 'Open Title run' }));

    expect(jumpToActivitySource).toHaveBeenCalledExactlyOnceWith('chat-1', { toolCallId: 'call-1' });
  });

  const openCommandRow = async () => {
    mockActivity.entries = [
      entry('run', { kind: 'command', state: 'needs-you', source: { toolCallId: 'call-1' }, title: 'Sub' }),
    ];
    renderStrip();
    fireEvent.click(screen.getByTestId('composer-activity-open'));
    await act(async () => {});
  };

  it('Open says so when the history does not hold it', async () => {
    jumpToActivitySource.mockResolvedValueOnce('missing');
    await openCommandRow();

    expect(mfToast.info).toHaveBeenCalledExactlyOnceWith('“Sub” started before the history shown here');
  });

  it('Open says nothing for a jump something else replaced', async () => {
    jumpToActivitySource.mockResolvedValueOnce('superseded');
    await openCommandRow();

    expect(mfToast.info).not.toHaveBeenCalled();
    expect(mfToast.error).not.toHaveBeenCalled();
  });

  it('Open says when the history could not be loaded', async () => {
    jumpToActivitySource.mockRejectedValueOnce(new Error('offline'));
    await openCommandRow();

    expect(mfToast.error).toHaveBeenCalledExactlyOnceWith('Could not load the message', { description: 'offline' });
  });

  it('a delegated task carries the panel’s filled robot', () => {
    mockActivity.entries = [entry('d', { kind: 'delegated' })];
    renderStrip();

    expect(screen.getByTestId('composer-activity-d').querySelector('.lucide-bot-filled')).not.toBeNull();
  });

  it('sends one Stop until it takes effect, and keeps the button’s focus', async () => {
    mockActivity.entries = [entry('a', { task: { id: 'bg-1', kind: 'agent' } as never })];
    renderStrip();
    const stop = screen.getByTestId('composer-activity-stop');
    stop.focus();

    fireEvent.click(stop);
    await act(async () => {});
    fireEvent.click(stop);

    expect(stopBackgroundTask).toHaveBeenCalledTimes(1);
    expect(stop).toHaveAttribute('aria-disabled', 'true');
    expect(stop).toHaveAccessibleName('Stopping Title a');
    expect(stop).toHaveFocus();
  });

  it('Stop on a delegated task cancels it, with no confirmation', () => {
    mockActivity.entries = [
      entry('d', {
        delegated: { taskId: 't9', itemId: 'c', title: 'D', status: 'running', waiting: false, updatedAt: 0 },
      }),
    ];
    renderStrip();

    fireEvent.click(screen.getByTestId('composer-activity-stop'));

    expect(cancelDelegatedTask).toHaveBeenCalledExactlyOnceWith('chat-1', 't9');
  });

  it('shows the recovered command title without Stop', () => {
    mockActivity.entries = taskEntries(
      [
        {
          id: 'bg-1',
          kind: 'bash',
          toolName: 'Bash',
          toolUseId: 'call-1',
          command: 'pnpm search:rebuild',
          description: 'Rebuild search index',
          outputPath: '/fixture/bg-1.output',
          startedAt: NOW - 5_000,
          endedAt: null,
          status: 'running',
          lastOutputLine: null,
          summary: null,
          usage: null,
          recovered: true,
        },
      ],
      [],
    );

    renderStrip();

    const row = screen.getByTestId('composer-activity-task:bg-1');
    expect(row).toHaveTextContent('Rebuild search index');
    expect(within(row).queryByTestId('composer-activity-stop')).not.toBeInTheDocument();
  });

  it('Stop on a background agent stops that task when the adapter can', () => {
    mockActivity.entries = [entry('a', { task: { id: 'bg-1', kind: 'agent' } as never })];
    renderStrip();

    fireEvent.click(screen.getByTestId('composer-activity-stop'));

    expect(stopBackgroundTask).toHaveBeenCalledExactlyOnceWith('chat-1', 'bg-1');
  });

  it('offers no Stop for a task on an adapter that cannot stop one', () => {
    mockActivity.adapterId = 'codex';
    mockActivity.entries = [entry('a', { task: { id: 'bg-1', kind: 'agent' } as never })];
    renderStrip();

    expect(screen.queryByTestId('composer-activity-stop')).toBeNull();
  });
});
