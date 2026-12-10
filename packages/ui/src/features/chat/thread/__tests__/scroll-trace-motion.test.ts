// @vitest-environment jsdom
import { fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { HISTORY_PREPEND_EVENT } from '../history-prepend-event';
import { createOwnerState } from '../scroll-owner-state';
import { LAND_FRAMES, QUIET_MS, watchMotion } from '../scroll-trace-motion';

/** The reader's block, `row` down a viewport over content `height` high. */
const layout = { row: 300, height: 5000 };
let viewport: HTMLElement;
let state: ReturnType<typeof createOwnerState>;
let motion: ReturnType<typeof watchMotion>;
let notes: [string, unknown[]][];
let jumped: ReturnType<typeof vi.fn<() => void>>;

const of = (kind: string) => notes.filter(([name]) => name === kind).map(([, values]) => values);
const announce = (chat: string) => window.dispatchEvent(new CustomEvent(HISTORY_PREPEND_EVENT, { detail: chat }));
const wheel = (deltaY: number) => fireEvent.wheel(viewport, { deltaY });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
  Object.assign(layout, { row: 300, height: 5000 });
  viewport = document.body.appendChild(document.createElement('div'));
  viewport.dataset.mfChatId = 'chat';
  viewport.innerHTML = '<p>Read</p>';
  const row = viewport.firstElementChild!;
  Object.defineProperties(viewport, { clientHeight: { value: 900 }, scrollHeight: { get: () => layout.height } });
  viewport.getBoundingClientRect = () => new DOMRect(0, 0, 800, 900);
  row.getBoundingClientRect = () => new DOMRect(0, layout.row, 0, 0);
  document.elementFromPoint = () => row;
  notes = [];
  jumped = vi.fn();
  state = createOwnerState(false, false);
  viewport.scrollTop = 1000;
  motion = watchMotion(viewport, state, (kind, detail) => void notes.push([kind, JSON.parse(detail)]), jumped);
});
afterEach(() => {
  motion.stop();
  viewport.remove();
  vi.useRealTimers();
});

/** A frame `ms` after the last one. */
const frameAfter = (ms: number) => {
  vi.advanceTimersByTime(ms);
  motion.frame();
};
it.each<[string, () => void, number[]]>([
  [
    'under the wheel, unless it came on time or the window was away',
    () => {
      wheel(-40);
      frameAfter(16);
      frameAfter(16);
      frameAfter(180);
      wheel(-40);
      frameAfter(7804);
    },
    [180],
  ],
  [
    'after a scroll of the reader’s own',
    () => {
      motion.frame();
      motion.sample('scroll');
      frameAfter(100);
      frameAfter(100);
    },
    [100, 100],
  ],
  [
    'while a page lands',
    () => {
      motion.frame();
      announce('chat');
      frameAfter(140);
      frameAfter(80);
    },
    [140, 80],
  ],
  [
    'but none while a busy page only follows its tail',
    () => {
      state.following = true;
      for (let frame = 0; frame < 10; frame++) {
        motion.sample('resize');
        motion.sample('scroll');
        frameAfter(100);
      }
    },
    [],
  ],
  [
    'but none long after the reader’s last input',
    () => {
      wheel(-40);
      for (let frame = 0; frame < 25; frame++) frameAfter(16);
      frameAfter(100);
    },
    [],
  ],
])('writes late frames %s', (_, run, waits) => {
  run();
  expect(of('stall').map(([wait]) => wait)).toEqual(waits);
});

it('follows the reader’s block from its page’s announcement, with the wheel input since', () => {
  announce('another-chat');
  motion.sample('resize');
  expect(of('land')).toEqual([]);
  announce('chat');
  wheel(-50.4);
  // The page pushed the block down by 800 and nothing put the position back.
  layout.row += 800;
  motion.sample('resize');
  for (let frame = 0; frame <= LAND_FRAMES; frame++) motion.frame();
  expect(of('land')).toEqual([
    ['start', 300, 0],
    ['resize', 800, -50],
    ...Array.from({ length: LAND_FRAMES }, () => ['frame', 800, -50]),
    ['end'],
  ]);
  motion.stop();
  wheel(36);
  expect(of('wheel').map(([delta]) => delta)).toEqual([-50]);
});

it('watches no landing while following, and ends one whose block left the document', () => {
  state.following = true;
  announce('chat');
  expect(of('land')).toEqual([]);
  state.following = false;
  announce('chat');
  viewport.replaceChildren();
  motion.sample('scroll');
  expect(of('land')).toEqual([['start', 300, 0], ['lost']]);
});

it.each<[string, number, number, () => void, number[][]]>([
  ['moved far against the wheel', 1655, -4, () => {}, [[655, -4]]],
  ['moved far with the wheel', 400, -200, () => {}, []],
  ['moved a little against the wheel', 1040, -4, () => {}, []],
  ['moved where the page has seen it', 4440, -4, () => motion.seen(), []],
  ['kept the reader’s place as content grew above', 3000, -4, () => void (layout.height = 7000), []],
])('takes a list that %s for a jump only if nothing explains it, and reports it once the wheel rests', (...row) => {
  const [, top, deltaY, explain, jumps] = row;
  viewport.scrollTop = top;
  explain();
  wheel(deltaY);
  vi.advanceTimersByTime(QUIET_MS - 1);
  viewport.scrollTop += Math.sign(deltaY);
  wheel(deltaY);
  vi.advanceTimersByTime(QUIET_MS - 1);
  expect(jumped).not.toHaveBeenCalled();
  vi.advanceTimersByTime(QUIET_MS);
  expect(of('jump')).toEqual(jumps);
  expect(jumped).toHaveBeenCalledTimes(jumps.length);
});
