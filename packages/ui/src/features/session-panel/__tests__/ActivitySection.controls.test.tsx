/** What an Activity row offers beside its click: Stop, a command's output, a workflow's phases, and where focus goes. */
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ClaudeWorkflowRun } from '@qlan-ro/mainframe-types';
import {
  button,
  clickRow,
  delegated,
  earlier,
  renderSection,
  row,
  rowOf,
  source,
  state,
  stops,
  task,
} from './activity-section-harness';

const agent = row('agent', { task, source });
const child = row('child', { kind: 'delegated', delegated, source });
const ended = (id: string) => row(id, { state: 'stopped', endedAt: 1, source });
const focusStop = (id: string) => act(() => button(`Stop ${id}`).focus());
const cancelled = { method: 'tool_call/cancel', params: { sessionId: 'chat-1', toolCallId: `task:${task.id}` } };

/** The row's right-click menu; every row here can be shown in the transcript. */
async function menuOf(id: string) {
  fireEvent.contextMenu(rowOf(id));
  await screen.findByRole('menuitem', { name: 'Show in transcript' });
  return screen.getAllByRole('menuitem').map((item) => item.textContent?.trim());
}
async function pick(id: string, name: string) {
  await menuOf(id);
  fireEvent.click(screen.getByRole('menuitem', { name }));
}

describe('ActivitySection — Stop', () => {
  it('stops a Claude task on its chat’s connection and cancels a delegated one from the row menu, and opens neither', async () => {
    renderSection(agent, child);
    await pick('agent', 'Stop');
    expect(stops.cancels()).toEqual([cancelled]);
    stops.answer();
    stops.taskEnd('chat-1', task.id);
    await waitFor(() => expect(state.toast.success).toHaveBeenCalledWith('Stopped “agent”'));
    expect(state.stop).not.toHaveBeenCalled();
    await pick('child', 'Stop');
    expect(state.cancel).toHaveBeenCalledExactlyOnceWith('chat-1', 't-1');
    expect(state.openSubagent).not.toHaveBeenCalled();
    expect(state.openTask).not.toHaveBeenCalled();
  });

  it('is offered only for work that can be stopped', async () => {
    const stops = () =>
      screen.queryAllByRole('button', { name: /^Stop / }).map((control) => control.getAttribute('aria-label'));
    const show = renderSection();
    for (const adapterId of ['codex', 'mock-cli', undefined]) {
      state.adapterId = adapterId;
      show(agent, child);
      expect(stops(), adapterId).toEqual(['Stop child']);
    }
    expect(await menuOf('agent')).toEqual(['Show in transcript']);
    await userEvent.keyboard('{Escape}');

    state.adapterId = 'claude';
    // The finished task's chat was resumed: its run can't be cancelled any more.
    const resumed = { ...child, delegated: { ...delegated, resumedState: 'running' as const } };
    show(agent, resumed, { ...ended('over'), task, source: { ...source, messageId: 'earlier' } });
    fireEvent.click(earlier());
    expect(stops()).toEqual(['Stop agent']);
    expect(await menuOf('child')).toEqual(['Show in transcript']);
  });

  it('asks once however often it is pressed, again after it failed, and says it stopped once it ended', async () => {
    renderSection(agent);
    fireEvent.click(button('Stop agent'));
    const stopping = await screen.findByRole('button', { name: 'Stopping agent' });
    expect(stopping).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(stopping);
    expect(stops.cancels()).toHaveLength(1);
    expect(rowOf('agent')).toHaveAccessibleName('Sub-agent: agent, stopping');
    expect(rowOf('agent')).toHaveTextContent('stopping');
    await menuOf('agent');
    expect(screen.getByRole('menuitem', { name: 'Stop' })).toHaveAttribute('aria-disabled', 'true');
    await userEvent.keyboard('{Escape}');

    stops.answer('task is gone');
    fireEvent.click(await screen.findByRole('button', { name: 'Stop agent' }));
    expect(state.toast.error).toHaveBeenCalledWith('Couldn’t stop “agent”', { description: 'task is gone' });
    expect(stops.cancels()).toHaveLength(2);
    // Accepted is not stopped: still stopping until the task ends, and not a third request.
    stops.answer();
    await act(async () => undefined);
    fireEvent.click(button('Stopping agent'));
    expect(stops.cancels()).toHaveLength(2);
    expect(state.toast.success).not.toHaveBeenCalled();
    stops.taskEnd('chat-1', task.id);
    await waitFor(() => expect(state.toast.success).toHaveBeenCalledWith('Stopped “agent”'));
  });
});

describe('ActivitySection — a background command’s output', () => {
  const command = row('Build', { kind: 'command', command: 'pnpm build', task, source });
  const opened = async () => within(await screen.findByRole('dialog', { name: 'Build' }));
  const open = () => {
    fireEvent.click(button('Full output of Build'));
    return opened();
  };

  it('is read whole when it opens, for a command only, and gives focus back to the row', async () => {
    state.output.mockResolvedValue({ text: '✓ built in 42s', truncated: false });
    const show = renderSection(command, agent);
    expect(screen.getAllByRole('button', { name: /^Full output/ })).toHaveLength(1);
    expect(await menuOf('agent')).not.toContain('Full output');
    await userEvent.keyboard('{Escape}');
    expect(state.output).not.toHaveBeenCalled();

    const dialog = await open();
    expect(await dialog.findByText('✓ built in 42s')).toBeInTheDocument();
    expect(dialog.getByText('pnpm build')).toBeInTheDocument();
    expect(dialog.queryByTestId('session-panel-output-truncated')).toBeNull();
    expect(state.output).toHaveBeenCalledExactlyOnceWith('chat-1', 'bg-1');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(rowOf('Build')).toHaveFocus());

    await open();
    state.chatId = 'chat-2';
    show();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('says when its start is left out, when there is none, and when it could not be read', async () => {
    state.output
      .mockResolvedValueOnce({ text: 'the end', truncated: true })
      .mockResolvedValueOnce({ text: '', truncated: false })
      .mockRejectedValueOnce(new Error('Output request failed (500)'));
    renderSection(command);
    await pick('Build', 'Full output');
    const notice = await (await opened()).findByTestId('session-panel-output-truncated');
    expect(notice).toHaveTextContent('The start is left out. This is the last 1 MB.');
    await userEvent.keyboard('{Escape}');
    expect(await (await open()).findByText('No output yet')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(await (await open()).findByRole('alert')).toHaveTextContent('Output request failed (500)');
  });

  it('is read again while the command runs, from its end unless the reader scrolled up', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const height = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(500);
    onTestFinished(() => {
      height.mockRestore();
      vi.useRealTimers();
    });
    const lines = ['one', 'one two', 'one two three', 'all'];
    for (const text of lines) state.output.mockResolvedValueOnce({ text, truncated: false });
    const show = renderSection(command);
    const dialog = await open();
    const box = await dialog.findByText('one');
    expect(box.scrollTop).toBe(500);
    expect(dialog.getByText('Still running')).toBeInTheDocument();

    height.mockReturnValue(900);
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(box).toHaveTextContent('one two');
    expect(box.scrollTop).toBe(900);

    fireEvent.scroll(box, { target: { scrollTop: 100 } });
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(box).toHaveTextContent('one two three');
    expect(box.scrollTop).toBe(100);

    show({ ...command, state: 'completed', endedAt: 1 });
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(box).toHaveTextContent('all');
    expect(dialog.queryByText('Still running')).toBeNull();
    expect(state.output).toHaveBeenCalledTimes(4);
  });

  it('stays open when its command ends, reads the rest, and gives focus to where the row went', async () => {
    state.output
      .mockResolvedValueOnce({ text: 'building', truncated: false })
      .mockResolvedValueOnce({ text: 'building, built', truncated: false });
    const show = renderSection(command);
    const dialog = await open();
    await dialog.findByText('building');
    show({ ...command, state: 'completed', endedAt: 1 });
    expect(screen.queryByTestId('session-panel-activity-Build')).toBeNull();
    expect(await dialog.findByText('building, built')).toBeInTheDocument();
    expect(state.output).toHaveBeenCalledTimes(2);
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(earlier()).toHaveFocus());
    fireEvent.click(earlier());
    expect(button('Full output of Build')).toBeInTheDocument();
  });

  it('is a Tab away from the row, before Stop', async () => {
    renderSection(command);
    for (const control of [
      screen.getByTestId('session-panel-activity-toggle'),
      rowOf('Build'),
      button('Full output of Build'),
      button('Stop Build'),
    ]) {
      await userEvent.tab();
      expect(control).toHaveFocus();
    }
    await userEvent.keyboard('{Enter}');
    expect(stops.cancels()).toEqual([cancelled]);
    expect(state.jump).not.toHaveBeenCalled();
  });
});

describe('ActivitySection — focus', () => {
  it('follows a stopped row into Earlier, back out of it, and to the row itself where Earlier is open', () => {
    const show = renderSection(child);
    focusStop('child');
    show({ ...child, state: 'stopped', endedAt: 1 });
    expect(earlier()).toHaveFocus();
    // Its chat went on.
    show({ ...child, delegated: { ...delegated, resumedState: 'running' } });
    expect(rowOf('child')).toHaveFocus();

    const command = row('build', { kind: 'command', task, source });
    const old = row('old', { kind: 'command', state: 'stopped', endedAt: 1, source });
    show(command, old);
    fireEvent.click(earlier());
    focusStop('build');
    show({ ...command, state: 'stopped', endedAt: 1 }, old);
    expect(rowOf('build')).toHaveFocus();
  });

  it('goes to the nearest row when the row or the group is gone, then to the column’s button', () => {
    const rows = (...ids: string[]) => ids.map((id) => row(id, { task, source }));
    const show = renderSection(...rows('a', 'b', 'c'));
    focusStop('b');
    show(...rows('a', 'c'));
    expect(rowOf('c')).toHaveFocus();
    act(() => screen.getByRole('button', { name: /2 agents/ }).focus());
    show(...rows('a'));
    expect(rowOf('a')).toHaveFocus();
    const toggle = document.body.appendChild(document.createElement('button'));
    toggle.dataset.rightColumnToggle = '';
    show();
    expect(toggle).toHaveFocus();
    toggle.remove();
  });

  it('is not taken from elsewhere, nor for another session’s rows', () => {
    const show = renderSection(agent, child);
    show(child);
    expect(document.body).toHaveFocus();
    focusStop('child');
    state.chatId = 'chat-2';
    show(row('other', { task, source }));
    expect(document.body).toHaveFocus();
  });

  it('stays on a row whose Stop goes away, and only if it was there', () => {
    const show = renderSection(agent);
    const offerStop = (offered: boolean) => {
      state.adapterId = offered ? 'claude' : 'codex';
      show(agent);
    };
    focusStop('agent');
    offerStop(false);
    expect(rowOf('agent')).toHaveFocus();
    offerStop(true);
    offerStop(false);
    expect(rowOf('agent')).toHaveFocus();
    act(() => rowOf('agent').blur());
    offerStop(true);
    offerStop(false);
    expect(document.body).toHaveFocus();
  });
});

describe('ActivitySection — a workflow', () => {
  const work = (index: number, phaseIndex: number, label: string, at: string, seconds: number) =>
    ({ index, agentId: `a${index}`, phaseIndex, label, state: at, durationMs: seconds * 1000 }) as never;
  const run = {
    taskId: 'wf-1',
    status: 'running',
    source: 'snapshot',
    phases: ['Lint', 'Typecheck', 'Build'].map((title, at) => ({ index: at + 1, title })),
    agents: [
      work(1, 1, 'Lint all', 'done', 18),
      work(2, 2, 'Typecheck ui', 'progress', 72),
      work(3, 2, 'Typecheck rs', 'done', 5),
      work(4, 9, 'Stray check', 'error', 4),
      work(5, 9, 'Stray build', 'progress', 18),
    ],
  } as unknown as ClaudeWorkflowRun;
  const workflow = row('checks', { kind: 'workflow', task, source });
  const phase = (index: number) => screen.getByTestId(`session-panel-workflow-phase-${index}`);
  const agents = (within = document.body) =>
    [...within.querySelectorAll('[aria-label^="Open "]')].map((el) => el.getAttribute('aria-label'));

  it('unfolds its phases, the running one’s running agents and those of no phase, which open on their own', () => {
    state.run = run;
    const show = renderSection(workflow);
    expect(rowOf('checks')).toHaveTextContent('phase 2 of 3');
    expect(rowOf('checks')).toHaveAttribute('aria-expanded', 'false');
    clickRow('checks');
    expect(state.jump).not.toHaveBeenCalled();

    const list = within(screen.getByRole('list', { name: 'checks phases' }));
    const statuses = list.getAllByRole('listitem').map((item) => item.getAttribute('data-status'));
    expect(statuses).toEqual(['done', 'running', 'pending']);
    expect(phase(1)).toHaveTextContent(/^1\. Lint.*18s/);
    // Side by side, so the longest agent: 72s, not 72s + 5s.
    expect(phase(2)).toHaveTextContent('1m 12s');
    expect(phase(3)).toHaveTextContent('waiting');
    const strays = ['Open Stray check in the workspace, failed, 4s', 'Open Stray build in the workspace, running, 18s'];
    expect(agents()).toEqual(['Open Typecheck ui in the workspace, running, 1m 12s', ...strays]);
    expect(agents(screen.getByRole('group', { name: 'Agents outside the phases' }))).toEqual(strays);
    fireEvent.click(screen.getByTestId('session-panel-workflow-agent-a2'));
    expect(state.openWorkflowAgent).toHaveBeenCalledExactlyOnceWith(
      { chatId: 'chat-1', taskId: 'wf-1', agentIndex: 2, title: 'Typecheck ui' },
      { focus: true },
    );

    state.run = { ...run, phases: [] };
    show(workflow);
    expect(agents()).toHaveLength(5);
    expect(screen.queryByText(/No phases/)).toBeNull();
  });

  it('stops from its unfolded row, which keeps the focus once it ended', () => {
    state.run = run;
    const show = renderSection(workflow);
    clickRow('checks');
    const stop = screen.getByTestId('session-panel-workflow-stop');
    fireEvent.click(stop);
    expect(stops.cancels()).toEqual([cancelled]);
    act(() => stop.focus());
    state.adapterId = 'codex';
    state.run = { ...run, status: 'stopped' };
    show(workflow);
    expect(screen.queryByTestId('session-panel-workflow-stop')).toBeNull();
    expect(rowOf('checks')).toHaveFocus();
    expect(phase(2)).not.toHaveAttribute('data-status', 'running');
  });
});
