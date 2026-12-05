import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import { useUiPrefs } from '@/store/ui-prefs';
import { NOW, entry, mockActivity, renderStrip, rowIds, setGates, type Front } from './activity-strip-test-harness';

describe('ActivityStrip — trailing columns', () => {
  it('reserves the same trailing slots with and without Stop, including when folded', () => {
    mockActivity.entries = [
      entry('stoppable', { startedAt: NOW - 3_720_000, task: { id: 'bg-1', kind: 'agent' } as never }),
      entry('checks', { startedAt: NOW - 3_240_000 }),
      entry('agent', { startedAt: NOW - 180_000 }),
    ];
    renderStrip();

    const withStop = screen.getByTestId('composer-activity-stoppable');
    const withoutStop = screen.getByTestId('composer-activity-agent');
    const time = within(withStop).getByText('1h 2m');
    const otherTime = within(withoutStop).getByText('3m');
    const stop = within(withStop).getByRole('button', { name: 'Stop Title stoppable' });
    expect(time.previousElementSibling).toContainElement(stop);
    expect(otherTime.previousElementSibling).toBeEmptyDOMElement();
    expect(otherTime.previousElementSibling?.className).toBe(time.previousElementSibling?.className);
    const list = screen.getByRole('list', { name: 'Ongoing work' });
    expect(list).toHaveClass('grid-cols-[auto_minmax(0,1fr)_auto_auto_auto]', 'gap-x-2');
    for (const row of within(list).getAllByRole('listitem')) {
      expect(row).toHaveClass('col-span-full', 'grid-cols-subgrid');
    }
    expect(time.previousElementSibling).toHaveClass('justify-end');
    expect(time).toHaveClass('text-right', 'tabular-nums', 'whitespace-nowrap');
    expect(otherTime.className).toBe(time.className);
    expect(time.childElementCount).toBe(0);
    expect(otherTime.childElementCount).toBe(0);

    fireEvent.click(screen.getByTestId('composer-activity-toggle'));

    expect(rowIds()).toEqual(['composer-activity-agent']);
    expect(otherTime.previousElementSibling).toBeEmptyDOMElement();
  });
});

describe('ActivityStrip — fold (K5)', () => {
  beforeEach(() => {
    mockActivity.entries = [
      entry('a', { startedAt: NOW - 30_000 }),
      entry('b', { startedAt: NOW - 20_000 }),
      entry('c', { startedAt: NOW - 10_000 }),
    ];
  });

  it('shows every row expanded by default, with a "Collapse to one row" chevron on the first', () => {
    renderStrip();

    expect(rowIds()).toEqual(['composer-activity-c', 'composer-activity-b', 'composer-activity-a']);
    expect(screen.getByTestId('composer-activity-toggle')).toHaveAttribute('aria-label', 'Collapse to one row');
    expect(screen.getByTestId('composer-activity-toggle')).toHaveAttribute('aria-expanded', 'true');
  });

  it('folds to the first row and says how many are hidden', () => {
    renderStrip();

    fireEvent.click(screen.getByTestId('composer-activity-toggle'));

    expect(rowIds()).toEqual(['composer-activity-c']);
    expect(screen.getByText('+2')).toBeInTheDocument();
    expect(screen.getByTestId('composer-activity-toggle')).toHaveAttribute('aria-label', 'Show all 3 ongoing items');
    expect(useUiPrefs.getState().activityStripCollapsed).toBe(true);
  });

  it('expands again from the folded row', () => {
    useUiPrefs.setState({ activityStripCollapsed: true });
    renderStrip();

    fireEvent.click(screen.getByTestId('composer-activity-toggle'));

    expect(rowIds()).toHaveLength(3);
    expect(useUiPrefs.getState().activityStripCollapsed).toBe(false);
  });

  it('remembers a fold from an earlier session', () => {
    useUiPrefs.setState({ activityStripCollapsed: true });

    renderStrip();

    expect(rowIds()).toEqual(['composer-activity-c']);
  });

  it('has no fold control for a single item', () => {
    mockActivity.entries = [entry('only')];
    renderStrip();

    expect(screen.queryByTestId('composer-activity-toggle')).toBeNull();
  });

  it('a lone item stays one row even when the fold preference is on', () => {
    useUiPrefs.setState({ activityStripCollapsed: true });
    mockActivity.entries = [entry('only')];
    renderStrip();

    expect(rowIds()).toEqual(['composer-activity-only']);
    expect(screen.queryByText(/^\+\d/)).toBeNull();
  });
});

describe('ActivityStrip — while a request shows above the composer (K10)', () => {
  const askedBy = (id: string): Front => ({
    entry: { requestId: 'req-1' },
    from: { matches: (e) => e.id === id },
  });

  beforeEach(() => {
    mockActivity.entries = [
      entry('a'),
      entry('b'),
      entry('waiting', {
        state: 'needs-you',
        delegated: { taskId: 't1', itemId: 'c', title: 'W', status: 'running', waiting: true, updatedAt: 0 },
      }),
    ];
  });

  it('steps back to one "Also ongoing" line with the running count and waiting count', () => {
    setGates(askedBy('nothing'));
    mockActivity.entries.push(entry('queued', { state: 'queued' }));

    renderStrip();

    const summary = screen.getByTestId('composer-activity-summary');
    expect(summary).toHaveTextContent('Also ongoing');
    expect(summary).toHaveTextContent('2 running');
    expect(summary).toHaveTextContent('1 more needs you');
    expect(rowIds()).toEqual(['composer-activity-summary']);
  });

  it('labels a summary containing only queued work', () => {
    setGates(askedBy('nothing'));
    mockActivity.entries = [entry('queued', { state: 'queued' })];
    renderStrip();

    expect(screen.getByTestId('composer-activity-summary')).toHaveTextContent('Also ongoing · 1 queued');
    expect(screen.getByTestId('composer-activity-gate-toggle')).toHaveAccessibleName('Show 1 ongoing item');
  });

  it('leaves out the item that is asking', () => {
    setGates(askedBy('waiting'));

    renderStrip();

    const summary = screen.getByTestId('composer-activity-summary');
    expect(summary).toHaveTextContent('2 running');
    expect(summary).not.toHaveTextContent('needs you');
  });

  it('shows nothing when the only item is the one asking', () => {
    mockActivity.entries = [entry('asker')];
    setGates(askedBy('asker'));

    const { container } = renderStrip();

    expect(container).toBeEmptyDOMElement();
  });

  it('says "Show N ongoing items" and unfolds the full list for this request', () => {
    setGates(askedBy('nothing'));
    renderStrip();

    const toggle = screen.getByTestId('composer-activity-gate-toggle');
    expect(toggle).toHaveAttribute('aria-label', 'Show 3 ongoing items');
    fireEvent.click(toggle);

    expect(rowIds()).toEqual(['composer-activity-waiting', 'composer-activity-a', 'composer-activity-b']);
    expect(screen.getByTestId('composer-activity-gate-toggle')).toHaveAttribute('aria-label', 'Collapse to one line');
  });

  it('folds back to one line when collapsed again', () => {
    setGates(askedBy('nothing'));
    renderStrip();
    fireEvent.click(screen.getByTestId('composer-activity-gate-toggle'));

    fireEvent.click(screen.getByTestId('composer-activity-gate-toggle'));

    expect(screen.getByTestId('composer-activity-summary')).toBeInTheDocument();
  });

  it('does not touch the remembered fold preference', () => {
    setGates(askedBy('nothing'));
    renderStrip();

    fireEvent.click(screen.getByTestId('composer-activity-gate-toggle'));

    expect(useUiPrefs.getState().activityStripCollapsed).toBe(false);
  });
});
