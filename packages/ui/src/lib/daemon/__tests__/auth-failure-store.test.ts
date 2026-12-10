import { expect, it, vi } from 'vitest';
import { clearAuthFailure, hasAuthFailure, markAuthFailure, subscribeAuthFailures } from '../auth-failure-store';

const { getHost } = vi.hoisted(() => ({ getHost: vi.fn() }));
vi.mock('@/lib/host', () => ({ getHost }));

it('marks one daemon for re-pair, tells subscribers once per change, and never touches the keyring', () => {
  const changed = vi.fn();
  const unsubscribe = subscribeAuthFailures(changed);

  markAuthFailure('d1');
  markAuthFailure('d1');
  expect([hasAuthFailure('d1'), hasAuthFailure('d2')]).toEqual([true, false]);
  expect(changed).toHaveBeenCalledTimes(1);

  clearAuthFailure('d1');
  clearAuthFailure('d1');
  expect(hasAuthFailure('d1')).toBe(false);
  expect(changed).toHaveBeenCalledTimes(2);

  unsubscribe();
  markAuthFailure('d1');
  expect(changed).toHaveBeenCalledTimes(2);
  // A 401 must not be able to clear a stored credential.
  expect(getHost).not.toHaveBeenCalled();
});
