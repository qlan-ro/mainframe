/**
 * The scroll owner against position changes the reader did not make. The sequences are the ones the transcript list
 * rig recorded in WKWebView: a layout between React's commit and the frame, rows swapped in one commit, and a move up
 * during growth that no layout explains (#519).
 */
import { act, fireEvent, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ACTIVITY_JUMP_EVENT } from '@/features/session-panel/activity-source';
import { useUiPrefs } from '@/store/ui-prefs';
import { TurnFixture, assistant, bash, running, text, user } from '../../messages/turn/__tests__/fixtures';
import {
  bottom,
  clamp,
  commit,
  driveLayout,
  following,
  layout,
  mountOwner,
  owner,
  pendingFrames,
  rerenderOwner,
  resized,
  runFrame,
  scrollTo,
  viewport,
  wheel,
} from './scroll-owner-fixture';

vi.mock('../../messages/AssistantForkAction', () => ({ AssistantForkAction: () => null }));
driveLayout();

/** An autosizing field in the footer sets its own height: a `style` change, no node. */
const footerFieldResizes = (client: number) =>
  act(async () => {
    screen.getByTestId('footer').querySelector('p')!.style.height = `${700 - client}px`;
    layout.client = client;
  });
const press = () => fireEvent.pointerDown(viewport.querySelector('p')!);
/** The reply grows 68 px and WebKit leaves the position 56 px up, with no input. */
const growthMovesUp = () => {
  layout.height += 68;
  layout.top -= 56;
};

it.each<[string, () => unknown]>([
  ['the composer cleared and the prompt landed', () => Object.assign(layout, { client: 600, height: 2129, top: 1400 })],
  [
    'a fold shrank the content and a row landed after it',
    async () => {
      await commit('content', { height: 1600, top: 1100 });
      await commit('content', { height: 1750 });
    },
  ],
  [
    'the browser anchored a fold above, and rows landed below',
    async () => {
      await commit('content', { height: 1940 });
      layout.top = 1440;
      await commit('content', { height: 2040 });
    },
  ],
  [
    'the composer cleared and then took a queued row',
    async () => {
      await commit('footer', { client: 602 });
      clamp();
      await commit('footer', { client: 562 });
    },
  ],
  [
    'a footer field changed only its style height',
    async () => {
      await footerFieldResizes(602);
      clamp();
      await footerFieldResizes(562);
    },
  ],
  [
    'the move stops between the lowest layout and the bottom',
    async () => {
      await commit('footer', { client: 602 });
      await commit('footer', { client: 562, top: 1420 });
    },
  ],
  [
    'rows are swapped at the same height, after a click',
    () => {
      press();
      fireEvent.pointerUp(window);
      return commit('content', { top: 1448 }, { remove: true });
    },
  ],
  ['rows leave and more lands', () => commit('content', { height: 2078, top: 1473 }, { remove: true })],
  ['the strip under the transcript swaps a row', () => commit('footer', { top: 1472 }, { remove: true })],
])('keeps following, back at the bottom at once, when %s', async (_, change) => {
  mountOwner();
  await change();
  fireEvent.scroll(viewport);
  expect(following()).toBe(true);
  expect(layout.top).toBe(bottom());
  layout.height += 50;
  resized();
  expect(layout.top).toBe(bottom());
});

it.each<[string, () => unknown]>([
  ['nothing changed the layout', () => (layout.top = 1444)],
  [
    'the move goes past every layout the footer made',
    async () => {
      await commit('footer', { client: 540 });
      await commit('footer', { client: 500, top: 1300 });
    },
  ],
  [
    'the owner has acted on the layout that would explain it',
    async () => {
      await commit('footer', { client: 602 });
      clamp();
      await commit('footer', { client: 562 });
      fireEvent.scroll(viewport);
      resized();
      layout.top = 1420;
    },
  ],
  ['rows only landed, at the same height', () => commit('content', { top: 1448 })],
  ['the footer only gained a node', () => commit('footer', { top: 1472 })],
  [
    'rows left while a pointer is held',
    () => {
      press();
      return commit('content', { top: 1448 }, { remove: true });
    },
  ],
  [
    'the content grew while a pointer is held (a selection dragged above the viewport)',
    () => {
      press();
      growthMovesUp();
    },
  ],
])('lets go at once of a move up when %s', async (_, change) => {
  mountOwner();
  await change();
  const place = layout.top;
  fireEvent.scroll(viewport);
  expect(following()).toBe(false);
  expect(layout.top).toBe(place);
  expect(pendingFrames()).toBe(0);
});

it('waits until the next frame has passed on a move up while the content grew, then pins again (#519)', () => {
  mountOwner();
  growthMovesUp();
  fireEvent.scroll(viewport);
  // The resize callback for that growth must not write while late input may still arrive.
  resized();
  runFrame();
  expect(layout.top).toBe(1444);
  expect(following()).toBe(true);
  runFrame();
  expect(layout.top).toBe(bottom());
  expect(owner.isPinned()).toBe(true);
  layout.height += 40;
  resized();
  expect(layout.top).toBe(bottom());
});

it.each<[string, () => unknown]>([
  ['a late upward wheel event (WebKit delivers it after its threaded scroll)', () => wheel(-40)],
  [
    'a touch that drags the content down',
    () => {
      fireEvent.touchStart(viewport, { touches: [{ clientY: 100 }] });
      fireEvent.touchMove(viewport, { touches: [{ clientY: 160 }] });
    },
  ],
  ['a scroll key', () => fireEvent.keyDown(viewport, { key: 'PageUp' })],
  ['a pointer going down (a selection drag starting)', press],
  ['a jump', () => window.dispatchEvent(new CustomEvent(ACTIVITY_JUMP_EVENT, { detail: { chatId: 'chat' } }))],
])('lets %s in that wait decide', (_, input) => {
  mountOwner();
  growthMovesUp();
  fireEvent.scroll(viewport);
  resized();
  input();
  expect(following()).toBe(false);
  runFrame();
  runFrame();
  layout.height += 40;
  resized();
  expect(layout.top).toBe(1444);
  expect(following()).toBe(false);
});

it('drops that wait when the viewport goes away', () => {
  const view = mountOwner();
  growthMovesUp();
  fireEvent.scroll(viewport);
  expect(pendingFrames()).toBe(1);
  view.unmount();
  expect(pendingFrames()).toBe(0);
});

it('stays at the tail while a real turn runs its steps and then folds', () => {
  useUiPrefs.setState({ showRunningSteps: true, finishedWork: 'fold' });
  const turn = (isRunning: boolean) => ({
    children: (controller: typeof owner.controller) => (
      <TurnFixture
        rootId="scroll-fold"
        messages={[
          user('Go', 'u'),
          isRunning
            ? assistant([bash('step', 'ls', running)], 'a', { running: true })
            : assistant([bash('step', 'ls'), text('Done.')], 'a'),
        ]}
        scroll={controller}
        isRunning={isRunning}
      />
    ),
  });
  mountOwner(turn(true));
  layout.height = 2300;
  resized();
  expect(layout.top).toBe(1800);
  layout.height = 1800;
  rerenderOwner(turn(false));
  expect(screen.getByTestId(/^chat-work-toggle-/)).toHaveAttribute('aria-expanded', 'false');
  clamp();
  scrollTo(layout.top);
  expect(following()).toBe(true);
  expect(layout.top).toBe(1300);
});
