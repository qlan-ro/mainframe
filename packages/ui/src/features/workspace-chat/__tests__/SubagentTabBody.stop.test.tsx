import { describe, it, expect } from 'vitest';
import { render, screen, act, fireEvent, waitFor } from '@testing-library/react';
import {
  ARGS,
  ConnectionStatusProvider,
  RECEIPT,
  RESULT,
  STOP,
  bg,
  body,
  event,
  show,
  status,
  world,
} from './subagent-tab-body-fixture';

describe('the task list', () => {
  const call = { args: ARGS, result: RECEIPT };
  const at = (state: 'connected' | 'reconnecting') => (
    <ConnectionStatusProvider value={{ state, daemonStatus: '' } as never}>{body()}</ConnectionStatusProvider>
  );

  it.each(['pending', 'refused'] as const)('keeps running and Stop while the next answer is %s', async (listing) => {
    world.tasks = [bg()];
    const view = await show(call);
    world.listing = listing;
    await event(view);
    expect(status()).toBe('running');
    expect(screen.getByTestId(STOP)).toBeEnabled();
  });

  it('hides running and Stop without a connection, and until a list has come after it; the text stays', async () => {
    world.call = call;
    world.tasks = [bg()];
    const view = render(at('connected'));
    await act(async () => undefined);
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
    await act(async () => undefined);
    away();

    world.listing = 'answered';
    await waitFor(() => expect(status()).toBe('running'), { timeout: 3_000 });
    expect(screen.getByTestId(STOP)).toBeVisible();
  });

  it('hides a running call that no task reports on, until a list has come after the connection', async () => {
    world.call = { args: ARGS };
    world.running = true;
    const view = render(at('connected'));
    await act(async () => undefined);
    expect(status()).toBe('running');
    view.rerender(at('reconnecting'));
    expect(status()).toBeNull();
    world.listing = 'pending';
    view.rerender(at('connected'));
    await act(async () => undefined);
    expect(status()).toBeNull();
  });

  it('keeps a settled status without a connection', async () => {
    world.call = call;
    world.tasks = [bg({ status: 'failed' })];
    const view = render(at('connected'));
    await act(async () => undefined);
    view.rerender(at('reconnecting'));
    expect(status()).toBe('failed');
  });

  it('is read again on every event, while the tab is in front', async () => {
    const view = await show({ args: ARGS });
    expect(world.list).toHaveBeenCalledTimes(1);
    await event(view);
    expect(world.list).toHaveBeenCalledTimes(2);
  });

  it('is not read behind another tab, and is brought up to date in front', async () => {
    const view = await show({ args: ARGS }, false);
    world.backgroundTasks = {};
    view.rerender(body(false));
    await act(async () => undefined);
    expect(world.list).not.toHaveBeenCalled();

    world.tasks = [bg()];
    view.rerender(body(true));
    await act(async () => undefined);
    expect(world.list).toHaveBeenCalledTimes(1);
    expect(status()).toBe('running');
  });
});

describe('Stop', () => {
  const call = { args: ARGS, result: 'Async agent launched' };

  it('stops a running background agent at once', async () => {
    world.tasks = [bg()];
    await show(call);
    fireEvent.click(screen.getByTestId(STOP));
    expect(world.stop).toHaveBeenCalledWith('parent', 'bg-1');
  });

  it('is asked for once, however often the list is read again', async () => {
    world.tasks = [bg()];
    const view = await show(call);
    fireEvent.click(screen.getByTestId(STOP));
    for (const listing of ['answered', 'refused', 'pending'] as const) {
      world.listing = listing;
      await event(view);
      expect(screen.getByTestId(STOP)).toBeDisabled();
      fireEvent.click(screen.getByTestId(STOP));
    }
    expect(world.stop).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['has ended', { status: 'completed' as const }, 'claude'],
    ['runs on a CLI that cannot stop one agent', {}, 'codex'],
  ])('is not offered for one that %s', async (_, task, adapterId) => {
    world.tasks = [bg(task)];
    world.adapterId = adapterId;
    await show(call);
    expect(screen.queryByTestId(STOP)).toBeNull();
  });

  it('is not offered for a running call that no task reports on', async () => {
    world.running = true;
    await show({ args: ARGS });
    expect(status()).toBe('running');
    expect(screen.queryByTestId(STOP)).toBeNull();
  });
});
