import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getActiveDaemon, setActiveDaemon } from '../daemon/active-daemon';
import { requestConfirm, useConfirmBridge } from '../confirm-bridge';

const bridge = () => useConfirmBridge.getState();

const first = getActiveDaemon();
const switchTo = (id: string) => setActiveDaemon({ ...first, id });

beforeEach(() => useConfirmBridge.setState({ pending: null }));
afterEach(() => setActiveDaemon(first));

it.each([true, false])('holds a request until the user answers %s, then clears it', async (answer) => {
  const settled = vi.fn();
  const promise = requestConfirm({ title: 'Remove "alpha"?' });
  void promise.then(settled);
  await Promise.resolve();
  expect(bridge().pending).toEqual({ title: 'Remove "alpha"?' });
  expect(settled).not.toHaveBeenCalled();

  bridge().resolve(answer);
  expect(bridge().pending).toBeNull();
  await expect(promise).resolves.toBe(answer);

  // A second answer has nothing left to resolve.
  expect(() => bridge().resolve(!answer)).not.toThrow();
  expect(bridge().pending).toBeNull();
});

it('a second request answers the first with false and takes its place', async () => {
  const first = requestConfirm({ title: 'Remove "alpha"?' });
  const second = requestConfirm({ title: 'Remove "beta"?' });

  await expect(first).resolves.toBe(false);
  expect(bridge().pending).toEqual({ title: 'Remove "beta"?' });
  bridge().resolve(true);
  await expect(second).resolves.toBe(true);
});

it('closes the questions of a worker that is no longer active, and keeps the ones that name their own', async () => {
  const open = requestConfirm({ title: 'Remove key?', action: async () => {} });
  bridge().start(bridge().pending!);
  const waiting = requestConfirm({ title: 'Remove branch?' });
  const app = requestConfirm({ title: 'Sign out?', worker: null });

  switchTo('studio');
  await expect(Promise.all([open, waiting])).resolves.toEqual([false, false]);
  expect(bridge().pending).toMatchObject({ title: 'Sign out?' });
  switchTo(first.id);
  bridge().resolve(true);
  await expect(app).resolves.toBe(true);
});

it('keeps the question when only the address or the token of its worker changes', () => {
  void requestConfirm({ title: 'Remove key?' });
  setActiveDaemon({ ...first, token: 'renewed' });
  expect(bridge().pending).toEqual({ title: 'Remove key?' });
});

it('never asks about a worker that was left before the question was ready', async () => {
  const other = requestConfirm({ title: 'Sign out?', worker: null });
  switchTo('studio');
  await expect(requestConfirm({ title: 'Merge?', worker: first.id })).resolves.toBe(false);
  expect(bridge().pending).toMatchObject({ title: 'Sign out?' });
  bridge().resolve(false);
  await other;
});

it('starts no attempt for a question that is closed', () => {
  void requestConfirm({ title: 'Remove key?', action: async () => {} });
  const question = bridge().pending!;
  expect(bridge().start(question)).toBe(true);
  expect(bridge().start(question)).toBe(true);
  switchTo('studio');
  switchTo(first.id);
  expect(bridge().start(question)).toBe(false);
});
