/** useStop — one Stop at a time for one run of a task, whichever control asked for it. */
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { BackgroundTask } from '@qlan-ro/mainframe-types';
import type { ActivityEntry } from '../activity-model';
import { stopKeyOf } from '../use-activity-actions';
import { backgroundStopKey, delegatedStopKey, resetStops, useStop } from '../use-stop';

vi.mock('@/lib/toast', () => ({ mfToast: { success: vi.fn(), error: vi.fn() } }));

type Request = (() => Promise<void>) | undefined;
/** Every request is answered by hand, in the order they were sent. */
let answers: { settle: () => void; fail: (error: Error) => void }[];
const request = vi.fn(() => new Promise<void>((settle, fail) => answers.push({ settle, fail })));

const bg = (id: string, startedAt = 1) => ({ id, startedAt }) as BackgroundTask;
interface Control {
  ask: Request;
  work: string;
}
const mount = (work = backgroundStopKey('c', bg('t1'))) =>
  renderHook(({ ask, work }: Control) => useStop('reviewer', ask, work), {
    initialProps: { ask: request, work } as Control,
  });
const press = (hook: ReturnType<typeof mount>) => act(async () => hook.result.current.onStop?.());
const stopping = (hook: ReturnType<typeof mount>) => hook.result.current.stopping;
const pass = (ms: number) => act(() => vi.advanceTimersByTime(ms));

beforeEach(() => {
  vi.useFakeTimers();
  resetStops();
  answers = [];
  request.mockClear();
});
afterEach(() => void vi.useRealTimers());

it('is ready again ten seconds after a request, whether it went through or never answers', async () => {
  const hook = mount();
  const lasts = () => {
    pass(9_999);
    expect(stopping(hook)).toBe(true);
    pass(1);
    expect(stopping(hook)).toBe(false);
  };
  await press(hook);
  lasts();
  await press(hook);
  expect(request).toHaveBeenCalledTimes(2);
  // The first one's late answer says nothing about the second.
  await act(async () => answers[0]!.fail(new Error('timed out')));
  await act(async () => answers[1]!.settle());
  lasts();
});

it('is offered at once for a later run of the task, which the end of the earlier Stop does not end', async () => {
  const hook = mount();
  await press(hook);
  const work = backgroundStopKey('c', bg('t1', 2));
  hook.rerender({ ask: undefined, work });
  expect(hook.result.current).toEqual({ onStop: undefined, stopping: false });
  hook.rerender({ ask: request, work });
  expect(stopping(hook)).toBe(false);

  await press(hook);
  await act(async () => answers[0]!.fail(new Error('task is gone')));
  expect(stopping(hook)).toBe(true);
  await press(hook);
  expect(request).toHaveBeenCalledTimes(2);
});

it('asks once for a task that several controls can stop, and shows it on all of them', async () => {
  const entry = { id: 'r1', title: 'reviewer' } as ActivityEntry;
  const row = mount(stopKeyOf({ ...entry, task: bg('t1') }, 'c'));
  const tab = mount();
  const other = mount(backgroundStopKey('c', bg('t2')));
  await press(row);
  await press(tab);
  expect(request).toHaveBeenCalledTimes(1);
  // One that no longer offers it, having lost its evidence or left the page, frees nobody else's.
  row.unmount();
  tab.rerender({ ask: undefined, work: backgroundStopKey('c', bg('t1')) });
  const reopened = mount();
  expect([reopened, other].map(stopping)).toEqual([true, false]);
  await press(reopened);
  expect(request).toHaveBeenCalledTimes(1);
  await press(other);
  expect(request).toHaveBeenCalledTimes(2);

  const child = { ...entry, delegated: { taskId: 't' } } as ActivityEntry;
  expect(stopKeyOf(child, 'c')).toBe(delegatedStopKey('c', 't'));
});
