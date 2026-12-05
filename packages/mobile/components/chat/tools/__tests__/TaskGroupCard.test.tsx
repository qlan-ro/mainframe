import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render } from '@testing-library/react';
import React from 'react';
import type { DisplayContent } from '@qlan-ro/mainframe-types';

vi.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));
vi.mock('lucide-react-native', () => {
  const Icon = () => React.createElement('span');
  return { Bot: Icon, ChevronRight: Icon, ChevronDown: Icon };
});
vi.mock('../../../ui/spin', () => ({ Spin: () => null }));

const session = vi.hoisted(() => ({ isHistoryContext: vi.fn(), loadOlder: vi.fn() }));

import { TaskGroupCard } from '../TaskGroupCard';
import { EarlierStepsProvider } from '../EarlierSteps';

const call = (id: string): DisplayContent => ({ type: 'tool_call', id, name: 'Read', input: {}, category: 'default' });
const block = { type: 'task_group' as const, agentId: 'task', taskArgs: {}, calls: [call('c3')] };

function renderCard(inChat = true) {
  return render(
    <EarlierStepsProvider value={inChat ? { isPartial: session.isHistoryContext, load: session.loadOlder } : undefined}>
      <TaskGroupCard block={block} renderChild={(child, key) => <i key={key} data-testid="child" />} />
    </EarlierStepsProvider>,
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  session.isHistoryContext.mockReset().mockReturnValue(false);
  session.loadOlder.mockReset().mockResolvedValue(true);
});
afterEach(() => vi.useRealTimers());

/** Lets the load the card defers until after its own render start. */
const startLoad = () => act(async () => void vi.advanceTimersByTime(0));
const header = (view: ReturnType<typeof renderCard>) => view.getByTestId('mf-task-group-header');

describe('TaskGroupCard earlier steps', () => {
  it('opens at once with its progress, then loads the steps before the loaded range', async () => {
    session.isHistoryContext.mockReturnValue(true);
    let finish!: (loaded: boolean) => void;
    session.loadOlder.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const view = renderCard();

    fireEvent.click(header(view));

    // Open and showing progress before the load — which re-renders the transcript — has started.
    expect(session.isHistoryContext).toHaveBeenCalledWith('task');
    expect(view.getByTestId('mf-task-group-loading')).toBeTruthy();
    expect(view.getAllByTestId('child')).toHaveLength(1);
    expect(session.loadOlder).not.toHaveBeenCalled();

    await startLoad();
    expect(session.loadOlder).toHaveBeenCalledWith('task');
    expect(view.getByTestId('mf-task-group-loading')).toBeTruthy();
    await act(async () => finish(true));
    expect(view.queryByTestId('mf-task-group-loading')).toBeNull();
    expect(view.queryByTestId('mf-task-group-retry')).toBeNull();
    expect(view.getAllByTestId('child')).toHaveLength(1);
  });

  it('keeps showing progress for as long as a slow page takes', async () => {
    session.isHistoryContext.mockReturnValue(true);
    let finish!: (loaded: boolean) => void;
    session.loadOlder.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const view = renderCard();

    fireEvent.click(header(view));
    await startLoad();
    await act(async () => void vi.advanceTimersByTime(9000));

    expect(view.getByTestId('mf-task-group-loading')).toBeTruthy();
    await act(async () => finish(true));
    expect(view.queryByTestId('mf-task-group-loading')).toBeNull();
  });

  it.each([
    ['rejects', () => session.loadOlder.mockRejectedValue(new Error('offline'))],
    ['resolves false', () => session.loadOlder.mockResolvedValue(false)],
  ])('offers a retry, not an endless spinner, when the load %s', async (_name, fail) => {
    session.isHistoryContext.mockReturnValue(true);
    fail();
    const view = renderCard();

    fireEvent.click(header(view));
    await startLoad();

    expect(view.queryByTestId('mf-task-group-loading')).toBeNull();
    expect(view.getByTestId('mf-task-group-retry')).toBeTruthy();
    expect(view.getAllByTestId('child')).toHaveLength(1);

    session.loadOlder.mockResolvedValue(true);
    fireEvent.click(view.getByTestId('mf-task-group-retry'));
    expect(view.getByTestId('mf-task-group-loading')).toBeTruthy();
    expect(view.queryByTestId('mf-task-group-retry')).toBeNull();
    await startLoad();
    expect(session.loadOlder).toHaveBeenCalledTimes(2);
    expect(view.queryByTestId('mf-task-group-loading')).toBeNull();
    expect(view.queryByTestId('mf-task-group-retry')).toBeNull();
  });

  it('offers no retry when the card stopped being context while the load was refused', async () => {
    session.isHistoryContext.mockReturnValueOnce(true).mockReturnValue(false);
    session.loadOlder.mockResolvedValue(false);
    const view = renderCard();

    fireEvent.click(header(view));
    await startLoad();

    expect(view.queryByTestId('mf-task-group-retry')).toBeNull();
    expect(view.queryByTestId('mf-task-group-loading')).toBeNull();
  });

  it('loads nothing for a card whose steps are all held', async () => {
    const view = renderCard();
    fireEvent.click(header(view));
    await startLoad();
    expect(session.loadOlder).not.toHaveBeenCalled();
    expect(view.queryByTestId('mf-task-group-loading')).toBeNull();
    expect(view.getAllByTestId('child')).toHaveLength(1);
  });

  it('loads nothing when closing the card again', async () => {
    session.isHistoryContext.mockReturnValue(true);
    const view = renderCard();
    fireEvent.click(header(view));
    await startLoad();
    fireEvent.click(header(view));
    await startLoad();
    expect(session.loadOlder).toHaveBeenCalledTimes(1);
    expect(view.queryAllByTestId('child')).toHaveLength(0);
  });

  it('does not start a second load for the card while one is in flight', async () => {
    session.isHistoryContext.mockReturnValue(true);
    session.loadOlder.mockReturnValue(new Promise(() => {}));
    const view = renderCard();

    fireEvent.click(header(view));
    await startLoad();
    fireEvent.click(header(view));
    fireEvent.click(header(view));
    await startLoad();

    expect(session.loadOlder).toHaveBeenCalledTimes(1);
    expect(view.getByTestId('mf-task-group-loading')).toBeTruthy();
  });

  it('never starts the load of a card that went away first', async () => {
    session.isHistoryContext.mockReturnValue(true);
    const view = renderCard();
    fireEvent.click(header(view));
    view.unmount();
    await startLoad();
    expect(session.loadOlder).not.toHaveBeenCalled();
  });

  it('has no session to load from outside a chat', async () => {
    session.isHistoryContext.mockReturnValue(true);
    const view = renderCard(false);
    fireEvent.click(header(view));
    await startLoad();
    expect(session.loadOlder).not.toHaveBeenCalled();
    expect(view.queryByTestId('mf-task-group-loading')).toBeNull();
  });
});
