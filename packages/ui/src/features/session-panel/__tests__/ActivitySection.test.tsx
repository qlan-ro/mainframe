/** What the Activity section lists, and what a click on one of its rows does. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import {
  NOW,
  button,
  clickRow,
  delegated,
  earlier,
  floats,
  renderSection,
  row,
  rowOf,
  source,
  state,
  task,
} from './activity-section-harness';
import { useRightColumn } from '@/store/right-column';

describe('ActivitySection', () => {
  it('lists ongoing work, needs-you first, and folds finished work under Earlier, the latest first', () => {
    const schedule = { kind: 'scheduled', state: 'scheduled' } as const;
    renderSection(
      row('gone', { kind: 'scheduled', state: 'removed', endedAt: 2 }),
      row('soon', { ...schedule, nextAt: NOW + 20 * 60_000 }),
      row('overdue', { ...schedule, nextAt: NOW - 60_000 }),
      row('nightly', { ...schedule, nextAt: NOW + 60_000, recurring: true }),
      row('someday', schedule),
      row('broken', { state: 'failed', endedAt: 4 }),
      row('line', { kind: 'delegated', state: 'queued' }),
      row('done', { state: 'completed', endedAt: new Date(2026, 10, 24, 9, 31).getTime() }),
      row('build', { kind: 'command' }),
      row('quit', { state: 'stopped', endedAt: 3 }),
      row('asking', { state: 'needs-you' }),
    );
    const names = () =>
      [...document.querySelectorAll('[data-activity-row]')].map((el) => el.getAttribute('aria-label'));
    const ongoing = [
      'Sub-agent: asking, needs you',
      'Sub-agent: line, queued',
      'Background command: build, running, 5m',
      'Scheduled: soon, in 20m',
      'Scheduled: overdue, due',
      'Scheduled: nightly, recurring',
      'Scheduled: someday, scheduled',
    ];
    expect(names()).toEqual(ongoing);
    expect(within(rowOf('asking')).getByText('needs you')).toHaveClass('text-warning');

    expect(button('Earlier, 4 items, 1 failed')).toHaveTextContent('1 failed');
    expect(earlier()).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(earlier());
    expect(names()).toEqual([...ongoing, 'Scheduled: gone, removed']);
    fireEvent.click(screen.getByRole('button', { name: /3 agents/ }));
    expect(names()).toEqual([
      ...ongoing,
      expect.stringMatching(/^Sub-agent: done, \d+h/),
      'Sub-agent: broken, failed',
      'Sub-agent: quit, stopped',
      'Scheduled: gone, removed',
    ]);
    expect(within(rowOf('broken')).getByText('failed')).toHaveClass('text-fail');
    fireEvent.click(earlier());
    expect(names()).toEqual(ongoing);
  });

  it('stays away without entries, scrolls into view once when asked for, and loads an open-ended history from Earlier', () => {
    let show = renderSection();
    expect(screen.queryByRole('region', { name: 'Activity' })).toBeNull();
    show(row('now'));
    const scrolled = vi.spyOn(Element.prototype, 'scrollIntoView');
    for (const times of [1, 2]) {
      act(() => useRightColumn.getState().revealActivity());
      expect(scrolled.mock.instances).toEqual(Array(times).fill(screen.getByTestId('session-panel-card-activity')));
    }
    cleanup();
    show = renderSection(row('now'));
    expect(scrolled).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId('session-panel-activity-earlier')).toBeNull();

    state.history = { hasMore: true, loading: false };
    state.loadEarlier.mockResolvedValue(undefined);
    show(row('done', { state: 'completed', endedAt: 1 }));
    expect(button('Earlier, 1 item or more')).toHaveTextContent('1+');
    fireEvent.click(earlier());
    fireEvent.click(screen.getByTestId('session-panel-load-earlier'));
    expect(state.loadEarlier).toHaveBeenCalledOnce();
  });
});

describe('ActivitySection — tasks that are not known', () => {
  it('says it is loading, and gives Earlier no counts', () => {
    state.known = false;
    renderSection(row('done', { state: 'failed', endedAt: 1 }));
    expect(screen.getByRole('status')).toHaveTextContent('Loading activity…');
    expect(button('Earlier')).toHaveTextContent(/^Earlier$/);
  });

  it('says why they could not be loaded, and loads them again', () => {
    Object.assign(state, { known: false, loadError: 'offline' });
    renderSection();
    expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t load all activity · offline');
    fireEvent.click(button('Retry'));
    expect(state.retry).toHaveBeenCalledOnce();
  });
});

describe('ActivitySection — row clicks', () => {
  it('goes to the transcript row of work that shows nowhere else, a workflow without its run included', () => {
    const kinds = ['monitor', 'command', 'scheduled', 'workflow'] as const;
    renderSection(...kinds.map((kind) => row(kind, { kind, source, task })));
    for (const kind of kinds) {
      useRightColumn.setState({ floating: true });
      expect(rowOf(kind)).not.toHaveAttribute('aria-expanded');
      clickRow(kind);
      // The floating panel would cover the row it went to.
      expect(floats(), kind).toBe(false);
    }
    expect(state.jump.mock.calls).toEqual(kinds.map(() => ['chat-1', source, expect.any(Function)]));
  });

  it('opens a sub-agent’s work and a sub-agent’s chat in the workspace', () => {
    renderSection(
      row('agent', { source, task }),
      row('early', { source: { toolCallId: 'call-0' }, task }),
      row('child', { kind: 'delegated', delegated }),
    );
    clickRow('agent');
    expect(floats()).toBe(false);
    clickRow('early');
    const focus = { focus: true };
    expect(state.openSubagent.mock.calls).toEqual([
      [{ chatId: 'chat-1', toolCallId: 'call-1', messageId: 'message-1', title: 'agent' }, focus],
      // Its call is in a part of the history that isn't loaded.
      [{ chatId: 'chat-1', toolCallId: 'call-0', messageId: undefined, title: 'early' }, focus],
    ]);

    useRightColumn.setState({ floating: true });
    clickRow('child');
    expect(state.openTask).toHaveBeenCalledExactlyOnceWith(state.threads, 'child', focus);
    expect(floats()).toBe(false);
    expect(state.jump).not.toHaveBeenCalled();
  });

  it('takes focus to the request of a sub-agent that needs you', () => {
    renderSection(row('agent', { state: 'needs-you', source, task }));
    clickRow('agent');
    expect(state.focusRequest).toHaveBeenCalledWith('chat-1');
    expect(state.openSubagent).not.toHaveBeenCalled();
  });

  it('says so when nothing in the loaded history stands for the row', () => {
    renderSection(row('r', { kind: 'background' }));
    clickRow('r');
    expect(state.toast.info).toHaveBeenCalledWith('“r” started before the history shown here');
    expect(state.jump).not.toHaveBeenCalled();
    expect(floats()).toBe(true);
  });
});

describe('ActivitySection — a jump that waits for history', () => {
  /** Jumps answered by hand, in the order they were asked for. */
  let held: { located: () => void; settle: (outcome: string) => void; fail: (error: unknown) => void }[];
  beforeEach(() => {
    vi.useFakeTimers();
    held = [];
    state.jump.mockImplementation(
      (_chatId: string, _source: unknown, located: () => void) =>
        new Promise((settle, fail) => held.push({ located, settle, fail })),
    );
  });
  afterEach(() => void vi.useRealTimers());
  const slow = (id = 'slow') => row(id, { kind: 'monitor', source });
  const loading = (id = 'slow') => screen.queryByRole('button', { name: `Monitor: ${id}, loading` }) !== null;
  const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  it('shows it on the row, in the open panel of its own session, until the message is there', async () => {
    const show = renderSection(slow());
    clickRow('slow');
    await wait(100);
    expect(loading()).toBe(false);
    await wait(100);
    expect(loading()).toBe(true);
    state.chatId = 'chat-2';
    show(slow());
    expect(loading()).toBe(false);
    state.chatId = 'chat-1';
    show(slow());
    expect(loading()).toBe(true);
    expect(floats()).toBe(true);
    act(() => held[0]!.located());
    expect(loading()).toBe(false);
    expect(floats()).toBe(false);
  });

  it('moves to the row clicked last, and the first one’s end says nothing and leaves it there', async () => {
    renderSection(slow('one'), slow('two'));
    clickRow('one');
    await wait(200);
    clickRow('two');
    await wait(200);
    expect([loading('one'), loading('two')]).toEqual([false, true]);
    await act(async () => held[0]!.settle('superseded'));
    expect(loading('two')).toBe(true);
    expect(state.toast.info).not.toHaveBeenCalled();
    await act(async () => held[1]!.settle('missing'));
    expect(loading('two')).toBe(false);
    expect(state.toast.info).toHaveBeenCalledExactlyOnceWith('“two” started before the history shown here');
    expect(state.toast.error).not.toHaveBeenCalled();
  });

  it('gives way to an agent’s transcript, a sub-agent’s chat and a request', async () => {
    const others = [
      row('agent', { source, task }),
      row('child', { kind: 'delegated', delegated }),
      row('asking', { state: 'needs-you', source, task }),
    ];
    renderSection(slow(), ...others);
    for (const { id } of others) {
      clickRow('slow');
      await wait(200);
      expect(loading(), id).toBe(true);
      state.cancelJump.mockClear();
      clickRow(id);
      expect(state.cancelJump, id).toHaveBeenCalled();
      expect(loading(), id).toBe(false);
    }
  });

  it('says why it failed, whatever the rejection is', async () => {
    renderSection(slow());
    const rejections: [unknown, string][] = [
      [new Error('offline'), 'offline'],
      [{ code: -32000, message: 'request timed out' }, 'request timed out'],
      [{ code: 1 }, 'Unknown error'],
    ];
    for (const [rejection, description] of rejections) {
      clickRow('slow');
      await wait(200);
      await act(async () => held.pop()!.fail(rejection));
      expect(state.toast.error).toHaveBeenLastCalledWith('Couldn’t load the message', { description });
      expect(loading()).toBe(false);
    }
  });
});

it('puts running agents into one group, with those the same message started, and folds it with the section', () => {
  const other = { ...source, messageId: 'earlier' };
  renderSection(
    row('active', { source }),
    row('done', { state: 'completed', startedAt: 0, endedAt: 300_000, source: { ...source, toolCallId: 'two' } }),
    row('elsewhere', { source: other }),
    row('over', { state: 'completed', endedAt: 1, source: { ...other, messageId: 'long ago' } }),
  );
  const group = () => screen.getByRole('button', { name: /3 agents/ });
  expect(group()).toHaveAttribute('aria-expanded', 'true');
  expect(rowOf('done')).toHaveTextContent(/5m$/);
  expect(rowOf('elsewhere')).toBeVisible();
  expect(button('Earlier, 1 item')).toBeInTheDocument();
  fireEvent.click(screen.getByTestId('session-panel-activity-toggle'));
  expect(group()).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByTestId('session-panel-activity-active')).toBeNull();
});

it.each([
  ['what is scheduled', ['scheduled'], '1 scheduled', ''],
  ['what is queued', ['queued', 'queued'], '2 queued', ''],
  [
    'both together, beside what runs and failed',
    ['running', 'queued', 'scheduled', 'failed'],
    '1 running · 2 waiting',
    ' · 1 failed',
  ],
] as const)(
  'counts %s in the header, where Earlier says what failed until the section is folded',
  (_what, states, counts, failed) => {
    renderSection(...states.map((state, index) => row(`${state}-${index}`, { state })));
    const header = screen.getByTestId('session-panel-activity-toggle');
    expect(header.textContent).toBe(`Activity${counts}`);
    fireEvent.click(header);
    expect(header.textContent).toBe(`Activity${counts}${failed}`);
  },
);
