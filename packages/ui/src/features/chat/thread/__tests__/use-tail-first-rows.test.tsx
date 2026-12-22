import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ACTIVITY_JUMP_EVENT } from '@/features/session-panel/activity-source';
import { useFindInChatStore } from '../../find/find-in-chat-store';
import { FIRST_ROWS, STEP_ROWS, useTailFirstRows } from '../use-tail-first-rows';

/** A viewport over the mounted rows, and the controller of the list that owns it. */
const size = { row: 200, client: 500, mounted: 0, top: 0 };
const viewport = document.createElement('div');
const contentHeight = () => Math.max(size.client, size.mounted * size.row);
Object.defineProperties(viewport, { clientHeight: { get: () => size.client }, scrollHeight: { get: contentHeight } });
const tail = { get: () => false, subscribe: () => () => undefined, set: vi.fn() };
const owner = {
  owned: true,
  chatId: 'chat',
  findOwner: true,
  viewportElement: { current: viewport },
  isFollowing: () => false,
  beginInteraction: () => () => undefined,
  beforePrepend: vi.fn(),
  followNow: () => void (size.top = contentHeight() - size.client),
  tailPending: tail,
};

const make = (count: number, from = 0) => Array.from({ length: count }, (_, i) => ({ id: `m${from + i}` }));
/** A row's place in the full list: `m12` is 12th. */
const order = (id: string): number | undefined => Number(id.slice(1));
type Props = { rows: { id: string }[]; orderOf?: typeof order };
function mount(rows: Props['rows']) {
  const view = renderHook(
    (props: Props) => {
      const shown = useTailFirstRows(props.rows, owner, props.orderOf ?? order);
      size.mounted = shown.length;
      return shown.map((row) => row.id);
    },
    { initialProps: { rows } as Props },
  );
  return { ...view, shown: () => view.result.current };
}
const frame = () => act(() => void vi.advanceTimersByTime(17));

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => setTimeout(() => callback(0), 16));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  useFindInChatStore.setState({ isOpen: false });
  Object.assign(size, { row: 200, client: 500, mounted: 0, top: 0 });
  Object.assign(owner, { findOwner: true, beforePrepend: vi.fn() });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('waits for the first messages, mounts the newest, then lands the rest above in slices the owner hears of', () => {
  const rows = make(40);
  const { shown, rerender } = mount([]);
  expect(shown()).toEqual([]);
  rerender({ rows });
  for (const [slices, count] of [FIRST_ROWS, FIRST_ROWS + STEP_ROWS, FIRST_ROWS + 2 * STEP_ROWS].entries()) {
    expect(shown()).toEqual(rows.slice(-count).map((row) => row.id));
    expect(owner.beforePrepend).toHaveBeenCalledTimes(slices);
    expect(tail.set).toHaveBeenLastCalledWith(true);
    frame();
  }
  expect(shown()).toHaveLength(40);
  expect(tail.set).toHaveBeenLastCalledWith(false);
});

it('paints the newest rows in a frame of their own before the first slice lands', () => {
  const callbacks: FrameRequestCallback[] = [];
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => callbacks.push(callback));
  const { shown } = mount(make(40));
  /** A frame: its callbacks run, then it paints what is mounted. */
  const paint = () => {
    act(() => callbacks.splice(0).forEach((callback) => callback(0)));
    return shown().length;
  };
  const tasks = () => act(() => void vi.advanceTimersByTime(0));
  tasks();
  expect(paint()).toBe(FIRST_ROWS);
  tasks();
  expect(paint()).toBe(FIRST_ROWS + STEP_ROWS);
});

it('takes in rows streamed at the end, and an older page, while the first window is still landing', () => {
  const { shown, rerender } = mount(make(40, 100));
  rerender({ rows: make(71, 70) });
  expect(shown()).toEqual(make(FIRST_ROWS + 1, 134).map((row) => row.id));
  for (let i = 0; i < 8; i++) frame();
  expect(shown()).toEqual(make(71, 70).map((row) => row.id));
});

const jump = (chatId: string) => () =>
  void window.dispatchEvent(new CustomEvent(ACTIVITY_JUMP_EVENT, { detail: { chatId } }));
const find = (isOpen: boolean) => useFindInChatStore.setState({ isOpen });
it.each<[string, () => void, boolean, number]>([
  ['a jump in this chat shows every row', jump('chat'), true, 40],
  ['a jump in another chat shows none', jump('other'), true, FIRST_ROWS],
  ['Find in the list it searches shows every row', () => find(true), true, 40],
  ['Find in another list shows none', () => find(true), false, FIRST_ROWS],
])('%s at once, for good', (_, reveal, findOwner, count) => {
  owner.findOwner = findOwner;
  const { shown } = mount(make(40));
  act(reveal);
  expect(shown()).toHaveLength(count);
  act(() => find(false));
  expect(shown()).toHaveLength(count);
});

it.each([
  ['keeps to the newest rows when they overflow', 200, 500, 40, 6],
  ['adds the slice that overflows', 30, 500, 60, 18],
  ['ends with the pass that mounts the last rows', 40, 500, 15, 15],
  ['stops at a window that never overflows', 2, 500, 40, 40],
  ['grows its steps for a long run of short rows', 4, 800, 400, 282],
  ['bounds the rows mounted for a run of near-empty ones', 1, 800, 1000, 570],
])('fills the viewport before the first paint, at the tail: %s', (_, row, client, count, mounted) => {
  Object.assign(size, { row, client });
  const { shown } = mount(make(count));
  expect(shown()).toHaveLength(mounted);
  expect(size.top).toBe(contentHeight() - client);
});

it('gets a new budget of passes before paint with each slice, so a run of near-empty rows lands within 20 frames', () => {
  Object.assign(size, { row: 1, client: 800 });
  const { shown } = mount(make(1000));
  for (let i = 0; i < 20; i++) frame();
  expect(shown()).toHaveLength(1000);
});

it.each<[string, (place: number) => boolean, typeof order, string]>([
  ['folds away', (place) => place < 40 || place > 56, order, 'm57 m58 m59'],
  [
    'leaves the window',
    (place) => place < 54 || place > 55,
    (id) => (id === 'm54' || id === 'm55' ? undefined : order(id)),
    'm56 m57 m58 m59',
  ],
])('goes on from the nearest row when the first mounted one %s', (_, stays, orderOf, expected) => {
  const { shown, rerender } = mount(make(60));
  expect(shown()[0]).toBe('m54');
  rerender({ rows: make(60).filter((row) => stays(order(row.id)!)), orderOf });
  expect(shown().join(' ')).toBe(expected);
});
