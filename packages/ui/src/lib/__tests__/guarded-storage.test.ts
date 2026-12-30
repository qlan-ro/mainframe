// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { guardedLocalStorage as storage } from '../guarded-storage';

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => void vi.restoreAllMocks());

/** A write the full storage refuses. */
function refused(value: string) {
  const full = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
    throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
  });
  storage.setItem('k', value);
  full.mockRestore();
}

it.each<[what: string, elsewhere: () => void, read: string | null]>([
  ['its own unwritten value while nothing else changed', () => {}, 'mine'],
  ['what another window stored since', () => localStorage.setItem('k', 'theirs'), 'theirs'],
  ['nothing when another window removed it since', () => localStorage.removeItem('k'), null],
])('reads %s', (_what, elsewhere, read) => {
  storage.setItem('k', 'old');
  refused('mine');
  elsewhere();
  expect(storage.getItem('k')).toBe(read);
});
