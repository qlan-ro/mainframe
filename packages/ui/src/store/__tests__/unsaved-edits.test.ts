// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useEditorStore } from '../editor';

const warning = vi.hoisted(() => vi.fn());
vi.mock('@/lib/toast', () => ({ mfToast: { warning } }));
import { keepUnsavedEdits } from '../unsaved-edits';

const store = () => useEditorStore.getState();
let stop: () => void;

/** Ends this run of the app and starts the next, which has only what was stored. */
function restart() {
  window.dispatchEvent(new Event('pagehide'));
  stop();
  useEditorStore.setState({ buffers: new Map() });
  stop = keepUnsavedEdits();
}

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  useEditorStore.setState({ buffers: new Map() });
  stop = keepUnsavedEdits();
});
afterEach(() => {
  stop();
  vi.useRealTimers();
});

it('brings unsaved edits back after a restart, with the content they started from', () => {
  store().setBuffer('a.ts', 'v1');
  store().setBuffer('b.ts', 'only opened');
  store().setBuffer('a.ts', 'mine', true);
  restart();
  expect([...store().buffers]).toEqual([['a.ts', { value: 'mine', dirty: true, base: 'v1' }]]);
});

it('stores an edit soon after typing, so a crash costs no more than that', () => {
  store().setBuffer('a.ts', 'mine', true);
  vi.advanceTimersByTime(500);
  stop();
  useEditorStore.setState({ buffers: new Map() });
  stop = keepUnsavedEdits();
  expect(store().getBuffer('a.ts')?.value).toBe('mine');
});

it('stores the last keystrokes when a quit hides the window', () => {
  store().setBuffer('a.ts', 'mine', true);
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  document.dispatchEvent(new Event('visibilitychange'));
  hidden.mockRestore();
  stop();
  useEditorStore.setState({ buffers: new Map() });
  stop = keepUnsavedEdits();
  expect(store().getBuffer('a.ts')?.value).toBe('mine');
});

it.each([
  ['saved', () => store().setBuffer('a.ts', 'mine', false)],
  ['dropped', () => store().clearBuffer('a.ts')],
])('forgets an edit once it is %s', (_name, end) => {
  store().setBuffer('a.ts', 'mine', true);
  restart();
  end();
  restart();
  expect(store().buffers.size).toBe(0);
});

it('skips a stored edit it cannot read and keeps the others', () => {
  store().setBuffer('a.ts', 'mine', true);
  localStorage.setItem('mf:unsaved-edit:b.ts', '{"value":');
  localStorage.setItem('mf:unsaved-edit:c.ts', '{"value":1}');
  restart();
  expect([...store().buffers.keys()]).toEqual(['a.ts']);
});

it('drops the older copy of an edit that no longer fits, and says once that it will not survive a restart', () => {
  const key = JSON.stringify(['p', '/repo', 'src/big.ts']);
  const setItem = localStorage.setItem.bind(localStorage);
  const full = vi.spyOn(localStorage, 'setItem').mockImplementation((name, value) => {
    if (value.includes('too much')) throw new DOMException('full', 'QuotaExceededError');
    setItem(name, value);
  });
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  for (const text of ['small', 'too much', 'too much more']) {
    store().setBuffer(key, text, true);
    vi.advanceTimersByTime(500);
  }

  expect(warning).toHaveBeenCalledOnce();
  expect(warning.mock.calls[0]![0]).toContain('big.ts');
  restart();
  expect(store().buffers.size).toBe(0);
  full.mockRestore();
  warn.mockRestore();
});
