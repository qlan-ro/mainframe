import { expect, it, vi } from 'vitest';
import { pendingCheckout, trackCheckout } from '../pending-checkouts';

it('runs a second switch after the first has ended, and a new session waits for both', async () => {
  let endFirst!: (switched: boolean) => void;
  void trackCheckout('p', () => new Promise<boolean>((resolve) => (endFirst = resolve)));
  const second = vi.fn(async () => true);
  void trackCheckout('p', second);
  const waiting = pendingCheckout('p');
  await Promise.resolve();
  expect(second).not.toHaveBeenCalled();
  endFirst(false);
  await expect(waiting).resolves.toBe(true);
  expect(second).toHaveBeenCalledTimes(1);
  expect(pendingCheckout('p')).toBeUndefined();
});
