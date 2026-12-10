/** The opt-in scroll trace over the real owner: when it writes itself to the log, and what it may write. */
import { act, fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { HostBridge } from '@qlan-ro/mainframe-types';
import { filterCommands, getPaletteCommands } from '@/features/palette/palette-commands';
import { resetHostForTesting, setHostForTesting } from '@/lib/host';
import { emitUserSent } from '../../controller/user-sent';
import { HISTORY_PREPEND_EVENT } from '../history-prepend-event';
import { createOwnerState } from '../scroll-owner-state';
import { saveScrollTrace, setTraceEnabled, startTrace, type ScrollTrace } from '../scroll-owner-trace';
import { noteScrollTrace } from '../scroll-trace-events';
import { LAND_FRAMES, QUIET_MS } from '../scroll-trace-motion';
import { opaqueTraceId } from '../scroll-trace-rows';
import { driveLayout, layout, mountOwner, owner, resized, runFrame, scrollTo, wheel } from './scroll-owner-fixture';

driveLayout();

type Entry = (number | string)[];
const log = vi.fn();
const dump = () => {
  const calls = log.mock.calls;
  return calls[calls.length - 1]![3] as { reason: string; counts: Record<string, number>; entries: Entry[] };
};
const wait = (ms: number) => void vi.advanceTimersByTime(ms);
let trace: ScrollTrace | null = null;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
  log.mockClear();
  setHostForTesting({ log } as unknown as HostBridge);
});
afterEach(() => {
  trace?.stop();
  trace = null;
  setTraceEnabled(false);
  resetHostForTesting();
  vi.useRealTimers();
});

it('is off until it is turned on, follows the setting on mounted owners, and forgets unmounted ones', () => {
  const view = mountOwner();
  scrollTo(300);
  expect(log).not.toHaveBeenCalled();
  expect(saveScrollTrace()).toBe(false);
  setTraceEnabled(true);
  expect(saveScrollTrace()).toBe(true);
  setTraceEnabled(false);
  expect(saveScrollTrace()).toBe(false);
  setTraceEnabled(true);
  view.unmount();
  expect(saveScrollTrace()).toBe(false);
  setTraceEnabled(true);
  expect(saveScrollTrace()).toBe(false);
});

const driftFor = (px: number) => {
  layout.top -= px;
  runFrame();
  runFrame();
};
const sendThenWheelAfter = (ms: number) => {
  act(() => emitUserSent(['thread']));
  wait(ms);
  wheel(-100);
};
const growthMovesUp = () => {
  layout.height += 68;
  scrollTo(layout.top - 56);
};
it.each<[string, string | null, () => void]>([
  ['a release nothing explains', 'release:scroll', () => scrollTo(1400)],
  ['a reader’s release up to 3 s after a send', 'release:wheel', () => sendThenWheelAfter(3000)],
  ['a reader’s release later than that', null, () => sendThenWheelAfter(3001)],
  ['a gap over 48 px that outlasts a frame', 'follow:drift', () => driftFor(49)],
  ['a gap of 48 px', null, () => driftFor(48)],
  [
    'a gap the owner closes before the next frame',
    null,
    () => {
      layout.top -= 49;
      runFrame();
      act(() => owner.pinToBottom());
      runFrame();
    },
  ],
  ['a move up while the content grew', 'defer', growthMovesUp],
  [
    'a follow held back by that move, once the five seconds are over',
    'held',
    () => {
      growthMovesUp();
      wait(5000);
      resized();
    },
  ],
  [
    'a jump under the wheel, once the wheel rests',
    'jump',
    () => {
      wheel(-4);
      scrollTo(100);
      layout.top = 700;
      wheel(-4);
      expect(log).not.toHaveBeenCalled();
      wait(QUIET_MS);
    },
  ],
  [
    'an older page landing',
    null,
    () => {
      wheel(-4);
      window.dispatchEvent(new CustomEvent(HISTORY_PREPEND_EVENT, { detail: 'chat' }));
      for (let frame = 0; frame < LAND_FRAMES; frame++) runFrame();
      wait(QUIET_MS);
    },
  ],
])('on %s, writes itself with the reason %s', (_, reason, run) => {
  setTraceEnabled(true);
  mountOwner();
  run();
  expect(log.mock.calls.map((call) => call[3].reason).pop() ?? null).toBe(reason);
});

it('writes numbers, reason codes and code locations, never text or paths', () => {
  setTraceEnabled(true);
  mountOwner();
  scrollTo(1400);
  expect(log).toHaveBeenCalledExactlyOnceWith('info', 'scroll-owner', 'scroll trace', expect.anything());
  const { entries } = dump();
  expect(entries.map((entry) => entry[1])).toEqual(expect.arrayContaining(['scroll', 'release:scroll']));
  for (const entry of entries) {
    const detail = entry[entry.length - 1];
    for (const value of entry.slice(0, -1)) expect(String(value)).toMatch(/^(-?[\d.]+|[a-z:]+)$/);
    const isRead = ['read', 'call', 'ops'].includes(String(entry[1]));
    expect(detail).toMatch(isRead ? /^[\w$.<>@:() [\]",-]+$/ : /^none$/);
  }
});

/** Traces a list of rows on its own; `add` returns the row's height, which the test changes. */
function traceList() {
  setTraceEnabled(true);
  const element = document.body.appendChild(document.createElement('div'));
  element.dataset.mfChatId = 'chat';
  element.tabIndex = -1;
  const list = element.appendChild(document.createElement('div'));
  list.dataset.testid = 'chat-message-list';
  const add = (id: string, kind: string, height: number) => {
    const row = Object.assign(document.createElement('p'), { textContent: 'private text' });
    Object.assign(row.dataset, { messageId: id, testid: kind });
    const size = { height, remove: () => row.remove() };
    Object.defineProperty(row, 'offsetHeight', { get: () => size.height });
    list.append(row);
    return size;
  };
  return { element, add, start: () => (trace = startTrace(element, createOwnerState(true, false))!) };
}

it('writes itself once per five seconds, and on request in between, with the keys and the focus before it', () => {
  const { element, start } = traceList();
  const { note } = start();
  note('release:scroll');
  wait(4999);
  note('release:scroll');
  expect(log).toHaveBeenCalledTimes(1);
  element.focus();
  fireEvent.keyDown(element, { key: 'Enter' });
  fireEvent.keyDown(element, { key: 'a' });
  filterCommands(getPaletteCommands(), 'save scroll trace')[0]!.run();
  expect(log).toHaveBeenCalledTimes(2);
  expect(dump().reason).toBe('manual');
  const inputs = dump().entries.filter(([, kind]) => kind === 'key' || kind === 'focus');
  // A typed character is never named.
  expect(inputs.map((entry) => entry[entry.length - 1])).toEqual(['div', 'Enter', 'other']);
  wait(1);
  note('release:scroll');
  expect(log).toHaveBeenCalledTimes(3);
  element.remove();
});

it('writes what the rows did, with opaque ids, on a visible change, a gap that opens and a decision', () => {
  Object.assign(layout, { height: 900, client: 300, top: 600 });
  const { add, start } = traceList();
  const local = add('local:private-1', 'chat-user-message', 100);
  const reply = add('private-2', 'chat-assistant-message', 800);
  const { note } = start();
  runFrame();
  noteScrollTrace('another-chat', 'run.stopped');
  noteScrollTrace('chat', 'local.removed', 'local:private-1');
  local.remove();
  add('private-3', 'chat-user-message', 35);
  add('private-4', 'private-row', 0);
  reply.height = 600;
  Object.assign(layout, { height: 635, top: 335 });
  runFrame();
  // The gap opens, though the content grew by less than a visible change.
  reply.height += 21;
  Object.assign(layout, { height: 656, top: 277 });
  runFrame();
  layout.top = 356;
  runFrame();
  // A row grew as much as others shrank: the geometry is the same.
  reply.height += 25;
  runFrame();
  note('defer');
  expect(log).not.toHaveBeenCalled();
  saveScrollTrace();

  const { entries } = dump();
  const details = (kind: string) =>
    entries.filter((entry) => entry[1] === kind).map((entry) => JSON.parse(String(entry[entry.length - 1])));
  expect(details('local.removed')).toEqual([[opaqueTraceId('local:private-1')]]);
  const anchor = [opaqueTraceId('private-2'), 'assistant'];
  const none = { added: [], removed: [], anchor };
  expect(details('rows')).toEqual([
    {
      delta: -265,
      anchor,
      added: [
        [opaqueTraceId('private-3'), 'user', 35],
        [opaqueTraceId('private-4'), 'other', 0],
      ],
      removed: [[opaqueTraceId('local:private-1'), 'local', 100]],
      changed: [[...anchor, -200]],
    },
    { ...none, delta: 21, changed: [[...anchor, 21]] },
    { ...none, delta: 0, changed: [[...anchor, 25]] },
    { ...none, delta: 0, changed: [] },
  ]);
  expect(JSON.stringify(entries)).not.toMatch(/private|run\.stopped/);
});

it('writes nothing for idle frames, and keeps the last 4000 entries with the full counts', () => {
  const { note } = traceList().start();
  note('sample');
  for (let frame = 0; frame < 60; frame++) runFrame();
  saveScrollTrace();
  expect(dump().counts).toEqual({ sample: 1, frame: 1 });
  expect(dump().entries).toHaveLength(2);
  for (let index = 0; index < 4001; index++) note('scroll');
  saveScrollTrace();
  expect(dump().counts.scroll).toBe(4001);
  expect(dump().entries).toHaveLength(4000);
  expect(dump().entries.every(([, kind]) => kind === 'scroll')).toBe(true);
});
