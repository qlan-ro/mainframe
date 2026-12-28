import { act, fireEvent, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ACTIVITY_JUMP_EVENT } from '@/features/session-panel/activity-source';
import { emitUserSent } from '../../controller/user-sent';
import { DOWN_INTENT_MS } from '../use-scroll-owner';
import {
  clamp,
  comeBack,
  driveLayout,
  following,
  grow,
  layout,
  mountOwner,
  owner,
  putAway,
  rerenderOwner,
  scrollTo,
  viewport,
  wheel,
} from './scroll-owner-fixture';

driveLayout();

const trigger = () => screen.getByTestId('trigger');
const key = (name: string, target: HTMLElement = viewport) => fireEvent.keyDown(target, { key: name });
const drag = (from: { x: number; y: number }, to: { x: number; y: number }) => {
  fireEvent.touchStart(viewport, { touches: [{ clientX: from.x, clientY: from.y }] });
  fireEvent.touchMove(viewport, { touches: [{ clientX: to.x, clientY: to.y }] });
};
const jump = (chatId: string) =>
  act(() => void window.dispatchEvent(new CustomEvent(ACTIVITY_JUMP_EVENT, { detail: { chatId } })));
const clock = (ms: number) => vi.spyOn(performance, 'now').mockReturnValue(ms);

it('opens at the tail, follows growth in the resize callback, and opens another chat at its tail', () => {
  mountOwner();
  expect(layout.top).toBe(1500);
  grow(300);
  expect(layout.top).toBe(1800);
  wheel(-40);
  scrollTo(900);
  layout.height = 3000;
  rerenderOwner({ thread: 'other' });
  expect(following()).toBe(true);
  expect(layout.top).toBe(2500);
});

it('comes back to the block the reader was on, though the content around it changed height', () => {
  mountOwner();
  wheel(-40);
  scrollTo(900);
  putAway();
  Object.assign(layout, { height: 2600, top: 0, row: layout.row + 250 });
  comeBack();
  expect(following()).toBe(false);
  expect(layout.top).toBe(1150);
});

it('comes back at the bottom when it was there, past what arrived meanwhile, and goes on following', () => {
  mountOwner();
  putAway();
  Object.assign(layout, { height: 3000, top: 0 });
  comeBack();
  expect(layout.top).toBe(2500);
  grow(100);
  expect(layout.top).toBe(2600);
});

it.each<[string, () => void]>([
  ['wheels up', () => wheel(-40)],
  ['drags the content down', () => drag({ x: 10, y: 300 }, { x: 10, y: 380 })],
  ['presses a key that scrolls up', () => key('PageUp')],
  ['opens a row', () => fireEvent.click(trigger())],
  ['jumps to a row', () => jump('chat')],
  ['is moved up by something else (Find, a programmatic jump)', () => scrollTo(300)],
])('lets go when the reader %s, and holds the place', (_, takeOver) => {
  mountOwner();
  takeOver();
  const place = layout.top;
  grow();
  expect(following()).toBe(false);
  expect(layout.top).toBe(place);
});

it.each<[string, () => void]>([
  ['typing in a field', () => key('ArrowUp', viewport.appendChild(document.createElement('textarea')))],
  ['a sideways drag', () => drag({ x: 10, y: 300 }, { x: 80, y: 300 })],
  [
    'collapsing a row',
    () => {
      trigger().setAttribute('aria-expanded', 'true');
      fireEvent.click(trigger());
    },
  ],
  [
    'opening a menu',
    () => {
      trigger().setAttribute('aria-haspopup', 'menu');
      fireEvent.click(trigger());
    },
  ],
  ['a jump in another chat', () => jump('other')],
  [
    'a scroll event that finds only new content',
    () => {
      layout.height += 200;
      fireEvent.scroll(viewport);
    },
  ],
])('keeps following through %s', (_, run) => {
  mountOwner();
  run();
  const place = layout.height - layout.client;
  grow();
  expect(layout.top).toBe(place + 100);
});

it.each<[string, () => void]>([
  ['presses End', () => key('End')],
  ['presses the jump button', () => act(() => owner.pinToBottom())],
  ['sends a message (#980)', () => act(() => emitUserSent(['thread']))],
  [
    'scrolls down into the bottom',
    () => {
      wheel(40);
      scrollTo(1500);
    },
  ],
  [
    'scrolls down while already at the bottom',
    () => {
      layout.top = 1500;
      wheel(40);
    },
  ],
])('follows again when the reader %s', (_, comeBack) => {
  mountOwner();
  wheel(-40);
  scrollTo(900);
  comeBack();
  expect(layout.top).toBe(1500);
  grow();
  expect(layout.top).toBe(1600);
});

it.each<[string, () => void]>([
  ['reaching the bottom with no downward input', () => scrollTo(1500)],
  [
    'reaching it long after the downward input',
    () => {
      clock(1000);
      wheel(40);
      clock(1001 + DOWN_INTENT_MS);
      scrollTo(1500);
    },
  ],
  [
    'a fold that clamps them to it after they nudged down (#521)',
    () => {
      clock(1000);
      wheel(60);
      scrollTo(1260);
      clock(1200);
      layout.height = 1600;
      clamp();
      fireEvent.scroll(viewport);
    },
  ],
])('does not take follow back for a reader above the bottom on %s', (_, arrive) => {
  mountOwner();
  wheel(-100);
  scrollTo(1200);
  arrive();
  const place = layout.top;
  grow(300);
  expect(following()).toBe(false);
  expect(layout.top).toBe(place);
});

it('moves to the tail on request, for rows that land before the resize observer exists, only while following', () => {
  mountOwner();
  layout.height = 2600;
  act(() => owner.controller.followNow?.());
  expect(layout.top).toBe(2100);
  wheel(-40);
  layout.top = 300;
  act(() => owner.controller.followNow?.());
  expect(layout.top).toBe(300);
});

it('opens a window around a jump target at its top and never follows in it; back at the tail it pins again', () => {
  mountOwner();
  rerenderOwner({ away: true });
  expect(layout.top).toBe(0);
  grow(300);
  expect(layout.top).toBe(0);
  wheel(40);
  scrollTo(1800);
  grow(200);
  expect(following()).toBe(false);
  expect(layout.top).toBe(1800);
  rerenderOwner({});
  expect(layout.top).toBe(2000);
  grow(300);
  expect(layout.top).toBe(2300);
});

it('opens directly into a history window without scrolling it to the live tail', () => {
  mountOwner({ away: true });
  grow();
  expect(layout.top).toBe(0);
  expect(following()).toBe(false);
});

it('opens a view read from its start where it is, and follows once the reader scrolls down to the bottom', () => {
  mountOwner({ openAt: 'top' });
  expect(following()).toBe(false);
  grow(300);
  expect(layout.top).toBe(0);
  layout.top = 1800;
  wheel(40);
  grow();
  expect(layout.top).toBe(1900);
});
