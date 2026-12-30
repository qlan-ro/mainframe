import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { DaemonTarget } from '@qlan-ro/mainframe-types';
import { Toaster } from '@/components/ui/sonner';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { mfToast } from '@/lib/toast';
import { deleteWithUndo, finishDeletes, resumeDeletes } from '../delete-with-undo';
import { STORAGE_KEY, storeDeletes, useDeletes, useIsDeleted } from '../pending';

const paired = vi.hoisted(() => vi.fn());
vi.mock('@/features/daemon/use-daemon-registry', async (original) => ({
  ...(await original<typeof import('@/features/daemon/use-daemon-registry')>()),
  daemonTarget: paired,
}));

const first = getActiveDaemon();
const request = vi.fn();
const answer = (status: number, body = '') => new Response(status === 204 ? null : body, { status });
const TASK = { kind: 'task', scope: 'p1', key: 't1', title: 'Water the figs', verb: 'Deleted' } as const;
const calls = () => request.mock.calls.map(([url, init]) => `${init.method} ${url}`);
const DELETED = `DELETE ${first.baseUrl}/api/plugins/todos/todos/t1`;

function List() {
  const deleted = useIsDeleted('task');
  return deleted(first.id, 't1') ? <p>No tasks</p> : <p>Water the figs</p>;
}

let stop = () => {};
/** A window of the app: what it left in storage is all the next one knows. */
function openWindow() {
  useDeletes.setState({ items: [], gone: new Set() });
  stop = resumeDeletes();
}

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const start = () => act(() => deleteWithUndo({ ...TASK, worker: first.id }));

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.stubGlobal(
    'fetch',
    request.mockReset().mockImplementation(async () => answer(204)),
  );
  localStorage.clear();
  openWindow();
  render(
    <>
      <List />
      <Toaster />
    </>,
  );
});

afterEach(async () => {
  window.dispatchEvent(new Event('pageshow'));
  await finishDeletes(() => true);
  stop();
  setActiveDaemon(first);
  storeDeletes([]);
  mfToast.dismiss(undefined as never);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('hides it at once, and deletes it only after ten seconds', async () => {
  start();
  expect(screen.getByText('No tasks')).toBeVisible();
  expect(await screen.findByText('Deleted “Water the figs”')).toBeInTheDocument();
  await wait(9_000);
  expect(request).not.toHaveBeenCalled();
  await wait(1_500);
  expect(calls()).toEqual([DELETED]);
  expect(screen.getByText('No tasks')).toBeVisible();
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull());
});

it('never deletes what Undo brought back, also when the window closes right after', async () => {
  start();
  fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
  expect(screen.getByText('Water the figs')).toBeVisible();
  window.dispatchEvent(new Event('pagehide'));
  await wait(60_000);
  openWindow();
  await wait(60_000);
  expect(request).not.toHaveBeenCalled();
});

it('deletes on the worker it was on, after a switch to another one', async () => {
  const attic = { ...first, id: 'attic', kind: 'remote', baseUrl: 'http://attic.test', token: 'x' } as DaemonTarget;
  setActiveDaemon(attic);
  act(() => deleteWithUndo({ ...TASK, worker: 'attic' }));
  setActiveDaemon(first);
  paired.mockResolvedValue(attic);
  await wait(11_000);
  expect(calls()).toEqual(['DELETE http://attic.test/api/plugins/todos/todos/t1']);
});

it('brings it back with the reason when the worker refuses', async () => {
  request.mockResolvedValue(answer(500, JSON.stringify({ success: false, error: 'The database is locked' })));
  start();
  await wait(11_000);
  expect(await screen.findByText('Couldn’t delete “Water the figs”')).toBeInTheDocument();
  expect(screen.getByText('The database is locked')).toBeInTheDocument();
  expect(screen.getByText('Water the figs')).toBeVisible();
});

it('counts something already gone as deleted', async () => {
  request.mockResolvedValue(answer(404, JSON.stringify({ success: false, error: 'Todo not found' })));
  start();
  await wait(11_000);
  expect(screen.getByText('No tasks')).toBeVisible();
  expect(screen.queryByText(/Couldn’t delete/)).toBeNull();
});

it('deletes as the window closes, and the next window finishes what was cut off', async () => {
  request.mockRejectedValueOnce(new TypeError('Load failed'));
  start();
  window.dispatchEvent(new Event('pagehide'));
  await wait(0);
  expect(calls()).toEqual([DELETED]);
  expect(localStorage.getItem(STORAGE_KEY)).toContain('t1');

  stop();
  act(openWindow);
  expect(screen.getByText('No tasks')).toBeVisible();
  await wait(16_000);
  expect(calls()).toEqual([DELETED, DELETED]);
  expect(localStorage.getItem(STORAGE_KEY)).toBe('[]');
});
