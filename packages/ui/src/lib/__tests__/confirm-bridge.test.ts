import { beforeEach, expect, it, vi } from 'vitest';
import { requestConfirm, useConfirmBridge } from '../confirm-bridge';

const bridge = () => useConfirmBridge.getState();

beforeEach(() => useConfirmBridge.setState({ pending: null }));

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
