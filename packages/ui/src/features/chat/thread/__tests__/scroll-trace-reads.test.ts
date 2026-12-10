// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createOwnerState } from '../scroll-owner-state';
import { watchLayoutReads } from '../scroll-trace-reads';

const div = () => document.createElement('div');
const note = vi.fn<(kind: string, detail: string) => void>();
const owner = createOwnerState(true, false);
let viewport: HTMLElement;
let content: HTMLElement;
let footer: HTMLElement;
let top: number;
let stop: () => void;

beforeEach(() => {
  note.mockClear();
  owner.following = true;
  [viewport, content, footer] = [div(), div(), div()];
  content.append(div(), div());
  footer.append(div());
  viewport.append(content, footer);
  document.body.append(viewport);
  top = 1000;
  Object.defineProperties(viewport, {
    scrollTop: { get: () => top },
    clientHeight: { value: 800 },
    scrollHeight: { value: 1800 },
  });
  stop = watchLayoutReads(viewport, content, owner, note, footer);
});
afterEach(() => {
  stop();
  document.body.replaceChildren();
});

/** Every entry, with a read's or a call's detail parsed. */
const notes = () => note.mock.calls.map(([kind, detail]) => [kind, kind === 'ops' ? detail : JSON.parse(detail)]);
const readHeight = () => void document.body.offsetHeight;

it('notes the read that first sees the position moved up, and whether a row had left in that task', async () => {
  readHeight();
  expect(note).not.toHaveBeenCalled();
  content.removeChild(content.firstChild!);
  top = 972;
  readHeight();
  const [[kind, [name, drop, armed, stack]]] = notes() as [[string, [string, number, number, string]]];
  expect([kind, name, drop, armed]).toEqual(['read', 'offsetHeight', 28, 1]);
  // The reader's own frame comes first, as a bare code location: no directory, nothing but names and positions.
  expect(stack).toMatch(/^[^<]*scroll-trace-reads\.test\.ts:\d+:\d+/);
  expect(stack).toMatch(/^[\w$.<>@:() [\]-]+$/);

  await Promise.resolve();
  top = 900;
  document.body.getBoundingClientRect();
  expect(notes()[1]).toEqual(['read', ['getBoundingClientRect', 72, 0, expect.any(String)]]);

  // A reader who is not following moves up by themselves.
  owner.following = false;
  top = 500;
  readHeight();
  expect(note).toHaveBeenCalledTimes(2);
});

it('writes down what ran between rows leaving and others landing, and each call that may lay out once', async () => {
  getComputedStyle(viewport);
  expect(note).not.toHaveBeenCalled();
  content.removeChild(content.firstChild!);
  content.removeChild(content.firstChild!);
  for (let index = 0; index < 3; index++) getComputedStyle(viewport);
  window.getSelection();
  content.appendChild(div());
  content.insertBefore(div(), content.firstChild);
  readHeight();
  expect(notes().map(([kind, [name]]) => [kind, name])).toEqual([
    ['call', 'getComputedStyle'],
    ['call', 'getSelection'],
  ]);
  note.mockClear();
  await Promise.resolve();
  expect(notes()).toEqual([['ops', 'R2 c:getComputedStyle3 c:getSelection A2 r:offsetHeight']]);

  // Rows that only leave are not worth an entry, and neither is a row landing by itself.
  note.mockClear();
  content.removeChild(content.firstChild!);
  await Promise.resolve();
  content.appendChild(div());
  await Promise.resolve();
  expect(note).not.toHaveBeenCalled();
});

it.each([
  ['not while the position is at the bottom: every keystroke in the composer swaps one', 1000, []],
  ['when it left the position short of the bottom', 972, [['ops', 'FR FA']]],
])('writes down a swap in the footer %s', async (_, position, expected) => {
  footer.removeChild(footer.firstChild!);
  footer.appendChild(div());
  top = position;
  await Promise.resolve();
  expect(notes()).toEqual(expected);
});

it('puts the accessors back when the last transcript stops', () => {
  const watched = [
    () => Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight')!.get,
    () => Object.getOwnPropertyDescriptor(window, 'getComputedStyle')!.get,
    () => Node.prototype.removeChild,
    () => Node.prototype.appendChild,
  ];
  const now = () => watched.map((read) => read());
  stop();
  const before = now();
  const stopFirst = watchLayoutReads(viewport, content, owner, note);
  const stopSecond = watchLayoutReads(div(), div(), owner, note);
  stopFirst();
  now().forEach((accessor, index) => expect(accessor).not.toBe(before[index]));
  stopSecond();
  expect(now()).toEqual(before);
});
