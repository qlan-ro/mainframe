// @vitest-environment jsdom
import { fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { HostBridge } from '@qlan-ro/mainframe-types';
import { resetHostForTesting, setHostForTesting } from '@/lib/host';
import { HISTORY_PREPEND_EVENT } from '../history-prepend-event';
import { createOwnerState } from '../scroll-owner-state';
import { setTraceEnabled, startTrace } from '../scroll-owner-trace';
import { LAND_FRAMES, QUIET_MS, watchMotion } from '../scroll-trace-motion';

let viewport: HTMLElement;
let row: HTMLElement;
let rowTop = 300;
let scrollHeight = 5000;
let notes: [string, unknown[]][] = [];
const note = (kind: string, detail: string) => void notes.push([kind, JSON.parse(detail)]);
const of = (kind: string) => notes.filter(([name]) => name === kind).map(([, values]) => values);
const lastLand = () => of('land')[of('land').length - 1];
const announce = (chat: string) => window.dispatchEvent(new CustomEvent(HISTORY_PREPEND_EVENT, { detail: chat }));

beforeEach(() => {
  notes = [];
  rowTop = 300;
  scrollHeight = 5000;
  viewport = document.createElement('div');
  viewport.dataset.mfChatId = 'chat';
  viewport.innerHTML = '<p>Read</p>';
  row = viewport.firstElementChild as HTMLElement;
  Object.defineProperty(viewport, 'clientHeight', { value: 900 });
  Object.defineProperty(viewport, 'scrollHeight', { get: () => scrollHeight });
  viewport.getBoundingClientRect = () => ({ top: 0, left: 0, width: 800, height: 900 }) as DOMRect;
  row.getBoundingClientRect = () => ({ top: rowTop }) as DOMRect;
  document.elementFromPoint = () => row;
  document.body.append(viewport);
});
afterEach(() => {
  viewport.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('writes every wheel event with its delta, up and down', () => {
  const motion = watchMotion(viewport, createOwnerState(false, false), note, vi.fn());
  fireEvent.wheel(viewport, { deltaY: -120.4 });
  fireEvent.wheel(viewport, { deltaY: 36 });
  motion.stop();
  fireEvent.wheel(viewport, { deltaY: 36 });
  expect(of('wheel').map(([delta]) => delta)).toEqual([-120, 36]);
});

it('writes a late frame under a moving list, and not one on time or one after the window was away', () => {
  const clock = vi.spyOn(performance, 'now').mockReturnValue(1000);
  const motion = watchMotion(viewport, createOwnerState(false, false), note, vi.fn());
  fireEvent.wheel(viewport, { deltaY: -40 });
  motion.frame();
  clock.mockReturnValue(1016);
  motion.frame();
  expect(of('stall')).toEqual([]);
  clock.mockReturnValue(1196);
  motion.frame();
  clock.mockReturnValue(9000);
  fireEvent.wheel(viewport, { deltaY: -40 });
  motion.frame();
  motion.stop();
  expect(of('stall')).toHaveLength(1);
  expect(of('stall')[0]![0]).toBe(180);
});

it('writes no late frame while the list is still, however many there are', () => {
  const clock = vi.spyOn(performance, 'now').mockReturnValue(1000);
  const state = createOwnerState(true, false);
  const motion = watchMotion(viewport, state, note, vi.fn());
  motion.frame();
  // Typing, or a turn streaming under a reader who follows it: the page is busy, the reader moves nothing.
  for (let at = 1100; at < 2000; at += 100) {
    clock.mockReturnValue(at);
    motion.sample('resize');
    motion.sample('scroll');
    motion.frame();
  }
  expect(of('stall')).toEqual([]);
  // The reader's last input was long ago by the time a frame is late.
  state.following = false;
  fireEvent.wheel(viewport, { deltaY: -40 });
  for (let at = 1916; at < 2300; at += 16) {
    clock.mockReturnValue(at);
    motion.frame();
  }
  clock.mockReturnValue(2400);
  motion.frame();
  expect(of('stall')).toEqual([]);
  // A scroll of their own, then two late frames.
  motion.sample('scroll');
  clock.mockReturnValue(2500);
  motion.frame();
  clock.mockReturnValue(2600);
  motion.frame();
  motion.stop();
  expect(of('stall').map(([wait]) => wait)).toEqual([100, 100]);
});

it('follows the reader’s block from the page’s announcement, with the wheel input since', () => {
  const motion = watchMotion(viewport, createOwnerState(false, false), note, vi.fn());
  announce('another-chat');
  motion.sample('resize');
  expect(of('land')).toEqual([]);
  announce('chat');
  fireEvent.wheel(viewport, { deltaY: -50 });
  // The page pushed the block down by 800 and nothing put the position back.
  rowTop += 800;
  motion.sample('resize');
  expect(of('land')).toEqual([
    ['start', 300, 0],
    ['resize', 800, -50],
  ]);
  for (let frame = 0; frame < LAND_FRAMES; frame++) motion.frame();
  expect(lastLand()).toEqual(['end']);
  motion.frame();
  expect(of('land').filter(([where]) => where === 'frame')).toHaveLength(LAND_FRAMES);
  motion.stop();
});

it('writes the late frames of a landing page', () => {
  const clock = vi.spyOn(performance, 'now').mockReturnValue(1000);
  const motion = watchMotion(viewport, createOwnerState(false, false), note, vi.fn());
  motion.frame();
  announce('chat');
  clock.mockReturnValue(1140);
  motion.frame();
  clock.mockReturnValue(1220);
  motion.frame();
  motion.stop();
  expect(of('stall').map(([wait]) => wait)).toEqual([140, 80]);
});

it('watches no landing while following, and ends one whose block left the document', () => {
  const state = createOwnerState(true, false);
  const motion = watchMotion(viewport, state, note, vi.fn());
  announce('chat');
  expect(of('land')).toEqual([]);
  state.following = false;
  announce('chat');
  row.remove();
  motion.sample('scroll');
  expect(lastLand()).toEqual(['lost']);
  motion.stop();
});

it('writes a jump when the wheel finds the list moved against it, and reports once the wheel rests', () => {
  vi.useFakeTimers();
  const jumped = vi.fn();
  viewport.scrollTop = 8405;
  const motion = watchMotion(viewport, createOwnerState(false, false), note, jumped);
  // The page never saw the list move: the next wheel tick, 4 px up, arrives 655 px further down.
  viewport.scrollTop = 9060;
  fireEvent.wheel(viewport, { deltaY: -4 });
  expect(of('jump')).toEqual([[655, -4]]);
  vi.advanceTimersByTime(QUIET_MS - 1);
  viewport.scrollTop = 9056;
  fireEvent.wheel(viewport, { deltaY: -4 });
  vi.advanceTimersByTime(QUIET_MS - 1);
  expect(jumped).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(jumped).toHaveBeenCalledTimes(1);
  expect(of('jump')).toHaveLength(1);
  motion.stop();
});

it('takes no move the page explains for a jump', () => {
  vi.useFakeTimers();
  const jumped = vi.fn();
  viewport.scrollTop = 1000;
  const motion = watchMotion(viewport, createOwnerState(false, false), note, jumped);
  // With the wheel, however far.
  viewport.scrollTop = 400;
  fireEvent.wheel(viewport, { deltaY: -200 });
  // Against it, by less than a reader would notice.
  viewport.scrollTop = 440;
  fireEvent.wheel(viewport, { deltaY: -4 });
  // The page saw the position since: the owner put it back after a page landed.
  viewport.scrollTop = 4440;
  motion.seen();
  fireEvent.wheel(viewport, { deltaY: -4 });
  // Rows landed above and the browser kept the reader's place: the content grew with the move.
  viewport.scrollTop = 6440;
  scrollHeight = 7000;
  fireEvent.wheel(viewport, { deltaY: -4 });
  vi.advanceTimersByTime(QUIET_MS * 2);
  motion.stop();
  expect(of('jump')).toEqual([]);
  expect(jumped).not.toHaveBeenCalled();
});

it('writes the trace by itself for a jump and not for a landing', () => {
  vi.useFakeTimers();
  const log = vi.fn();
  let tick: FrameRequestCallback = () => undefined;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    tick = callback;
    return 1;
  });
  setHostForTesting({ log } as unknown as HostBridge);
  setTraceEnabled(true);
  const trace = startTrace(viewport, createOwnerState(false, false))!;
  try {
    announce('chat');
    for (let frame = 0; frame < LAND_FRAMES; frame++) tick(0);
    vi.advanceTimersByTime(QUIET_MS);
    expect(log).not.toHaveBeenCalled();
    // The owner's entry marks the position as seen, so the move to 700 is a jump and the one before is not.
    viewport.scrollTop = 100;
    trace.note('scroll');
    viewport.scrollTop = 700;
    fireEvent.wheel(viewport, { deltaY: -4 });
    expect(log).not.toHaveBeenCalled();
    vi.advanceTimersByTime(QUIET_MS);
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0]![3]).toMatchObject({ reason: 'jump', counts: { jump: 1, land: LAND_FRAMES + 2 } });
  } finally {
    trace.stop();
    vi.unstubAllGlobals();
    setTraceEnabled(false);
    resetHostForTesting();
  }
});
