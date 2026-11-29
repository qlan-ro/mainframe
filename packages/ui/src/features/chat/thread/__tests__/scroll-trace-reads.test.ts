// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { createOwnerState } from '../scroll-owner-state';
import { watchLayoutReads } from '../scroll-trace-reads';

const offsetHeight = () => Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight')!.get;

function transcript() {
  const viewport = document.createElement('div');
  const content = document.createElement('div');
  const row = document.createElement('div');
  content.append(row);
  viewport.append(content);
  document.body.append(viewport);
  const position = { top: 1000 };
  Object.defineProperty(viewport, 'scrollTop', { configurable: true, get: () => position.top });
  Object.defineProperty(viewport, 'clientHeight', { configurable: true, get: () => 800 });
  return { viewport, content, row, position };
}

afterEach(() => document.body.replaceChildren());

it('notes the read that first sees the position moved up, and whether a row had left in that task', async () => {
  const { viewport, content, row, position } = transcript();
  const current = createOwnerState(true, false);
  const note = vi.fn();
  const stop = watchLayoutReads(viewport, content, current, note);
  try {
    void document.body.offsetHeight;
    expect(note).not.toHaveBeenCalled();

    content.removeChild(row);
    position.top = 972;
    void document.body.offsetHeight;
    expect(note).toHaveBeenCalledTimes(1);
    const [kind, detail] = note.mock.calls[0]!;
    const [name, drop, armed, stack] = JSON.parse(detail as string);
    expect([kind, name, drop, armed]).toEqual(['read', 'offsetHeight', 28, 1]);
    // The reader's own frame comes first, as a bare code location: no directory, nothing but names and positions.
    expect(stack).toMatch(/^[^<]*scroll-trace-reads\.test\.ts:\d+:\d+/);
    expect(stack).toMatch(/^[\w$.<>@:() [\]-]+$/);
    expect(stack).not.toContain('/');

    await Promise.resolve();
    position.top = 900;
    document.body.getBoundingClientRect();
    expect(JSON.parse(note.mock.calls[1]![1] as string).slice(0, 3)).toEqual(['getBoundingClientRect', 72, 0]);

    // A reader who is not following moves up by themselves.
    current.following = false;
    position.top = 500;
    void document.body.offsetHeight;
    expect(note).toHaveBeenCalledTimes(2);
  } finally {
    stop();
  }
});

it('notes calls that may lay out only once a row has left, a few per task', () => {
  const { viewport, content, row } = transcript();
  const note = vi.fn();
  const stop = watchLayoutReads(viewport, content, createOwnerState(true, false), note);
  try {
    getComputedStyle(viewport);
    expect(note).not.toHaveBeenCalled();
    content.removeChild(row);
    for (let index = 0; index < 10; index++) getComputedStyle(viewport);
    expect(note.mock.calls.map(([kind, detail]) => [kind, JSON.parse(detail as string)[0]])).toEqual(
      Array.from({ length: 6 }, () => ['call', 'getComputedStyle']),
    );
  } finally {
    stop();
  }
});

it('puts the accessors back when the last transcript stops', () => {
  const before = offsetHeight();
  const removeChild = Node.prototype.removeChild;
  const ownStyle = Object.prototype.hasOwnProperty.call(window, 'getComputedStyle');
  const first = transcript();
  const second = transcript();
  const stopFirst = watchLayoutReads(first.viewport, first.content, createOwnerState(true, false), vi.fn());
  const stopSecond = watchLayoutReads(second.viewport, second.content, createOwnerState(true, false), vi.fn());
  expect(offsetHeight()).not.toBe(before);
  stopFirst();
  expect(offsetHeight()).not.toBe(before);
  stopSecond();
  expect(offsetHeight()).toBe(before);
  expect(Node.prototype.removeChild).toBe(removeChild);
  expect(Object.prototype.hasOwnProperty.call(window, 'getComputedStyle')).toBe(ownStyle);
});
