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

it('notes calls that may lay out only once a row has left, each name once per task', () => {
  const { viewport, content, row } = transcript();
  const note = vi.fn();
  const stop = watchLayoutReads(viewport, content, createOwnerState(true, false), note);
  try {
    getComputedStyle(viewport);
    expect(note).not.toHaveBeenCalled();
    content.removeChild(row);
    for (let index = 0; index < 3; index++) getComputedStyle(viewport);
    window.getSelection();
    expect(note.mock.calls.map(([kind, detail]) => [kind, JSON.parse(detail as string)[0]])).toEqual([
      ['call', 'getComputedStyle'],
      ['call', 'getSelection'],
    ]);
  } finally {
    stop();
  }
});

it('writes down what ran between rows leaving and others landing, once the task is over', async () => {
  const { viewport, content, row } = transcript();
  const note = vi.fn();
  const stop = watchLayoutReads(viewport, content, createOwnerState(true, false), note);
  try {
    const kept = content.appendChild(document.createElement('div'));
    content.removeChild(row);
    content.removeChild(kept);
    getComputedStyle(viewport);
    content.appendChild(document.createElement('div'));
    content.insertBefore(document.createElement('div'), content.firstChild);
    void document.body.offsetHeight;
    await Promise.resolve();
    const ops = note.mock.calls.filter(([kind]) => kind === 'ops');
    expect(ops).toEqual([['ops', 'R2 c:getComputedStyle A2 r:offsetHeight']]);

    // Rows that only leave are not worth an entry, and neither is a row landing by itself.
    note.mockClear();
    content.removeChild(content.firstChild!);
    await Promise.resolve();
    content.appendChild(document.createElement('div'));
    await Promise.resolve();
    expect(note).not.toHaveBeenCalled();
  } finally {
    stop();
  }
});

it('writes down a swap in the footer only when it left the position short of the bottom', async () => {
  const { viewport, content, position } = transcript();
  const footer = document.createElement('div');
  const strip = footer.appendChild(document.createElement('div'));
  viewport.append(footer);
  Object.defineProperty(viewport, 'scrollHeight', { configurable: true, get: () => 1800 });
  const note = vi.fn();
  const stop = watchLayoutReads(viewport, content, createOwnerState(true, false), note, footer);
  try {
    // At the bottom after it (1800 high, 800 showing, at 1000): a keystroke in the composer does this all the time.
    footer.removeChild(strip);
    const next = footer.appendChild(document.createElement('div'));
    await Promise.resolve();
    expect(note).not.toHaveBeenCalled();

    footer.removeChild(next);
    footer.appendChild(document.createElement('div'));
    position.top = 972;
    await Promise.resolve();
    expect(note.mock.calls.filter(([kind]) => kind === 'ops')).toEqual([['ops', 'FR FA']]);
  } finally {
    stop();
  }
});

it('puts the accessors back when the last transcript stops', () => {
  const before = offsetHeight();
  const removeChild = Node.prototype.removeChild;
  const appendChild = Node.prototype.appendChild;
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
  expect(Node.prototype.appendChild).toBe(appendChild);
  expect(Object.prototype.hasOwnProperty.call(window, 'getComputedStyle')).toBe(ownStyle);
});
