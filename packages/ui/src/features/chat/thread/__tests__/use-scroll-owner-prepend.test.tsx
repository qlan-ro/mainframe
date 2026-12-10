/** An older page landing above the reader, under the plain list's scroll owner. */
import { act } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { HISTORY_PREPEND_EVENT } from '../history-prepend-event';
import {
  commit,
  driveLayout,
  layout,
  mountOwner,
  owner,
  rerenderOwner,
  resized,
  runFrame,
  scrolledBy,
  wheel,
} from './scroll-owner-fixture';

driveLayout();

const readAt = (top: number) => {
  wheel(-40);
  layout.top = top;
  layout.row = top + 300;
};
const record = () => act(() => owner.controller.beforePrepend?.());
const announce = (chat: string) =>
  act(() => void window.dispatchEvent(new CustomEvent(HISTORY_PREPEND_EVENT, { detail: chat })));
const land = (height: number) => {
  layout.height += height;
  layout.row += height;
  resized();
};

it.each<[string, () => void, number[], number]>([
  [
    'adds near the top what the browser did not, relatively',
    () => {
      readAt(22);
      record();
      land(840);
    },
    [840],
    862,
  ],
  [
    'does nothing where the browser held the reader',
    () => {
      readAt(22);
      record();
      layout.top += 840;
      land(840);
    },
    [],
    862,
  ],
  [
    'leaves a reader further down to the browser',
    () => {
      readAt(800);
      record();
      land(840);
    },
    [],
    800,
  ],
  [
    'restores that reader on an engine without overflow-anchor',
    () => {
      vi.stubGlobal('CSS', { supports: () => false });
      readAt(800);
      record();
      land(840);
    },
    [],
    1640,
  ],
  [
    'only follows while following',
    () => {
      record();
      land(840);
    },
    [],
    2340,
  ],
  [
    'answers the announcement of its own chat only',
    () => {
      readAt(22);
      announce('other');
      land(400);
      announce('chat');
      land(500);
    },
    [500],
    522,
  ],
  [
    'forgets a page from before the window changed',
    () => {
      readAt(200);
      record();
      rerenderOwner({ away: true });
      land(300);
    },
    [],
    0,
  ],
  [
    'forgets a page from before a chat switch',
    () => {
      readAt(22);
      record();
      rerenderOwner({ thread: 'other' });
      land(500);
    },
    [],
    2000,
  ],
])('%s', (_, run, corrections, top) => {
  mountOwner();
  run();
  expect(scrolledBy).toEqual(corrections);
  expect(layout.top).toBe(top);
});

it('holds a reader at offset 0, and says the landing is pending from the record until its resize', () => {
  mountOwner({ openAt: 'top' });
  const { landing } = owner.controller;
  expect(landing?.()).toBe(false);
  record();
  expect(landing?.()).toBe(true);
  land(600);
  expect(scrolledBy).toEqual([600]);
  expect(landing?.()).toBe(false);
});

it.each<[string, ('record' | 'rows' | 'frame')[], number[]]>([
  ['dropped two frames after the rows changed', ['record', 'rows', 'frame', 'frame'], []],
  ['kept for a slow commit', ['record', 'frame', 'frame', 'frame', 'rows', 'frame'], [500]],
  ['not dropped by an older record’s frames', ['record', 'rows', 'frame', 'record', 'frame', 'rows'], [500]],
])('a record no resize used is %s', async (_, steps, corrections) => {
  mountOwner();
  readAt(22);
  for (const step of steps) {
    if (step === 'record') record();
    else if (step === 'frame') runFrame();
    else await commit('content', {});
  }
  land(500);
  expect(scrolledBy).toEqual(corrections);
});
