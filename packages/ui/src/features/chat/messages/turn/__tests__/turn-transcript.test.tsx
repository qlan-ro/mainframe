/** The work row: how a turn folds under its record, and what keeps it open. */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useUiPrefs } from '@/store/ui-prefs';
import {
  assistant,
  bash,
  failed,
  plainList,
  prompt,
  running,
  stamp,
  stamps,
  system,
  text,
  tool,
  user,
} from './fixtures';
import { header, isOpen, row, show } from './transcript-harness';

const { renderToolRow } = vi.hoisted(() => ({ renderToolRow: vi.fn() }));
vi.mock('../ToolRow', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../ToolRow')>();
  return {
    ...actual,
    ToolRow: (props: React.ComponentProps<typeof actual.ToolRow>) => {
      renderToolRow(props.part.toolCallId);
      return <actual.ToolRow {...props} />;
    },
  };
});

vi.mock('../../AssistantForkAction', () => ({ AssistantForkAction: () => null }));
vi.mock('@/lib/api/background-tasks', () => ({
  listBackgroundTasks: vi.fn().mockResolvedValue([]),
  readBackgroundTaskOutput: vi.fn().mockResolvedValue(''),
}));

beforeEach(() => useUiPrefs.setState({ finishedWork: 'fold' }));
afterEach(() => {
  document.getSelection()?.removeAllRanges();
  vi.clearAllMocks();
});

describe('the work row', () => {
  it('folds an ended turn under one row and keeps its answer', () => {
    show([
      prompt('Hi', 'user', { facts: { durationMs: 134_000 } }),
      assistant([bash('b', 'ls'), text('Looking'), tool(), text('All done')], 'a', {
        stamps: stamps('user', ['work', 'work', 'work', 'answer']),
      }),
    ]);
    expect(header()).toHaveAccessibleName('Worked for 2m 14s');
    expect(isOpen()).toBe(false);
    expect(row('b')).toBeNull();
    expect(screen.getByText('All done')).toBeVisible();
    expect(screen.queryByText('Looking')).toBeNull();
  });

  it('does not mount completed tool rows when replay first populates a folded transcript', () => {
    show([user('Hi'), assistant([bash('replayed', 'ls'), text('Done')])]);
    expect(renderToolRow).not.toHaveBeenCalledWith('replayed');
    expect(isOpen()).toBe(false);
    fireEvent.click(header());
    expect(row('replayed')).toBeVisible();
    expect(renderToolRow).toHaveBeenCalledWith('replayed');
  });

  it('opens on its rows, with the agent’s words between them', () => {
    show([user('Hi'), assistant([bash('b', 'ls'), text('Looking'), tool(), text('All done')])]);
    fireEvent.click(header());
    expect(row('b')).toBeVisible();
    expect(screen.getByText('Looking')).toBeVisible();
    expect(row('read-a')).toBeVisible();
    fireEvent.click(header());
    expect(row('b')).toBeNull();
  });

  it('has no record while the turn runs, only its steps, and folds them under one once it ends', async () => {
    const step = bash('b', 'ls');
    const view = show([user('Hi'), assistant([step], 'a', { running: true })]);
    expect(screen.queryByTestId(/^chat-work-header-/)).toBeNull();
    expect(row('b')).toBeVisible();
    view.update([user('Hi'), assistant([step, text('Done')], 'a')]);
    await waitFor(() => expect(isOpen()).toBe(false));
    expect(header()).toHaveAccessibleName('Worked');
    expect(header().closest('[data-work-state]')!.querySelector('.animate-spin')).toBeNull();
  });

  it.each([
    ['', 'hidden', 'a call runs (its row says so)', [bash('b', 'ls', running)]],
    ['', 'hidden', 'its calls are over, for the quiet gap’s first second', [bash('b', 'ls')]],
    ['', 'hidden', 'its text streams', [bash('b', 'ls'), text('So far')]],
  ] as const)('says “%s” (%s) at the bottom of the running turn while %s', (word, phase, _when, parts) => {
    show([user('Hi'), assistant([...parts], 'a', { running: true })], { isRunning: true, scroll: plainList() });
    const progress = screen.getByTestId('chat-turn-progress');
    expect(progress).toHaveAttribute('data-phase', phase);
    expect(progress).toHaveTextContent(word ? new RegExp(`^${word}$`) : /^$/);
    // The one sign the turn runs is last, after the turn's rows.
    const list = screen.getByTestId('chat-message-list');
    expect(list.lastElementChild).toBe(progress);
    expect(screen.queryByTestId(/^chat-work-header-/)).toBeNull();
  });

  it('stays open when the setting keeps finished work open', () => {
    useUiPrefs.setState({ finishedWork: 'open' });
    show([user('Hi'), assistant([bash('b', 'ls'), text('Done')])]);
    expect(isOpen()).toBe(true);
  });

  it('draws one row for a turn a compaction splits, and none for a plain reply', () => {
    show([
      prompt('Hi'),
      assistant([bash('one', 'ls')], 'a1', { stamps: stamps('user', ['work']) }),
      system('s', { isCompacted: true, turn: stamp('user', 'marker') }),
      assistant([bash('two', 'pwd'), text('Done')], 'a2', { stamps: stamps('user', ['work', 'answer']) }),
      prompt('Thanks', 'u2'),
      assistant([text('Welcome')], 'a3', { stamps: stamps('u2', ['answer']) }),
    ]);
    expect(screen.getAllByTestId(/^chat-work-header-/)).toHaveLength(1);
    fireEvent.click(header());
    expect(row('one')).toBeVisible();
    expect(row('two')).toBeVisible();
  });

  it.each([
    ['cancelled', 'Stopped', 'stopped'],
    ['failed', 'Ended on an error', 'error'],
    ['completed', 'Finished', 'finished'],
  ] as const)('says how a %s turn ended', (state, word, at) => {
    show([
      prompt('Hi', 'user', { facts: { end: at } }),
      assistant([bash('b', 'ls'), text('Done')], 'a', { presentation: { state } }),
    ]);
    expect(header()).toHaveAccessibleName(new RegExp(`^${word}:`));
    expect(header().closest('[data-work-state]')).toHaveAttribute('data-work-state', at);
  });

  it('claims no end nobody told of, and shows no check', () => {
    show([user('Hi'), assistant([bash('b', 'ls'), text('Done')], 'a', { presentation: { state: 'invalid' } })]);
    expect(header()).toHaveAccessibleName('Worked');
    expect(header().closest('[data-work-state]')).toHaveAttribute('data-work-state', 'neutral');
    expect(header().closest('[data-work-state]')!.querySelector('.lucide-check')).toBeNull();
    expect(isOpen()).toBe(false);
  });

  it('does not fold a turn that claims no end while a step’s outcome is unknown', () => {
    const lost = bash('b', 'ls', { result: undefined, providerMetadata: {} });
    const said = { presentation: { state: 'invalid' } } as const;
    show([user('Hi'), assistant([lost, text('Done')], 'a', said)]);
    expect([header().getAttribute('aria-label'), isOpen()]).toEqual(['Worked', true]);
  });
});

describe('what keeps a turn open', () => {
  const step = bash('b', 'ls');
  const live = [user('Hi'), assistant([step], 'a', { running: true })];
  const ended = [user('Hi'), assistant([step, text('Done')], 'a')];

  it('the viewer’s own choice', async () => {
    const view = show(live);
    view.update(ended);
    await waitFor(() => expect(isOpen()).toBe(false));
    fireEvent.click(header());
    view.update([...ended, user('More', 'u2'), assistant([text('Ok')], 'b')]);
    await act(async () => {});
    expect(screen.getByTestId('chat-row-b')).toBeVisible();
  });

  it('a row they opened, until they close it', async () => {
    const view = show(live);
    fireEvent.click(screen.getByTestId('chat-row-b-toggle'));
    view.update(ended);
    await act(async () => {});
    expect(isOpen()).toBe(true);
    fireEvent.click(screen.getByTestId('chat-row-b-toggle'));
    await waitFor(() => expect(isOpen()).toBe(false));
  });

  it('a selection inside it, until it clears', async () => {
    const view = show(live);
    const range = document.createRange();
    range.selectNodeContents(row('b')!);
    document.getSelection()!.addRange(range);
    fireEvent(document, new Event('selectionchange'));
    view.update(ended);
    await act(async () => {});
    expect(isOpen()).toBe(true);
    document.getSelection()!.removeAllRanges();
    fireEvent(document, new Event('selectionchange'));
    await waitFor(() => expect(isOpen()).toBe(false));
  });

  it('focus inside it', async () => {
    const view = show(live);
    act(() => screen.getByTestId('chat-row-b-toggle').focus());
    view.update(ended);
    await act(async () => {});
    expect(isOpen()).toBe(true);
  });
});

describe('streaming', () => {
  it('keeps the text node of a line that becomes a step', async () => {
    const view = show([user('Hi'), assistant([text('Let me check')], 'a', { running: true })]);
    const node = await screen.findByText('Let me check');
    view.update([user('Hi'), assistant([text('Let me check'), bash('b', 'ls', running)], 'a', { running: true })]);
    await waitFor(() => expect(node.closest('[data-work-turn]')).not.toBeNull());
    expect(screen.getByText('Let me check')).toBe(node);
  });

  it('shows a running step with its live verb', () => {
    show([user('Hi'), assistant([bash('b', 'cargo test', running)], 'a', { running: true })]);
    const step = within(row('b')!);
    expect(step.getByText('Running', { selector: 'span:not(.sr-only)' })).toBeVisible();
    expect(step.getByText('cargo test')).toBeVisible();
  });
});

describe('a manual choice', () => {
  it('outlives a step that turns out failed', async () => {
    const view = show([user('Hi'), assistant([bash('b', 'ls'), text('Done')])]);
    fireEvent.click(header());
    fireEvent.click(header());
    view.update([
      user('Hi'),
      assistant([bash('b', 'ls', failed), text('Done')], 'message', {
        stamps: [stamp('user', 'work', { outcome: 'failed' }), stamp('user', 'answer')],
      }),
    ]);
    await act(async () => {});
    expect(isOpen()).toBe(false);
    expect(header()).toHaveAccessibleName('Worked');
    expect(screen.queryByRole('button', { name: 'Show the failed step', hidden: true })).not.toBeInTheDocument();
  });
});
