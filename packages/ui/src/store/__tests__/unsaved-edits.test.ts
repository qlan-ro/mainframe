// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useEditorStore } from '../editor';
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
