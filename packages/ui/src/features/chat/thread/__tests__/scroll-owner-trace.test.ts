// @vitest-environment jsdom
import { fireEvent } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { HostBridge } from '@qlan-ro/mainframe-types';
import { filterCommands, getPaletteCommands } from '@/features/palette/palette-commands';
import { resetHostForTesting, setHostForTesting } from '@/lib/host';
import { createOwnerState } from '../scroll-owner-state';
import { observeScrollOwner } from '../scroll-owner-observe';
import { saveScrollTrace, setTraceEnabled, startTrace } from '../scroll-owner-trace';
import { noteScrollTrace } from '../scroll-trace-events';
import { opaqueTraceId } from '../scroll-trace-rows';

it('limits automatic dumps to one per five seconds and saves on demand during cooldown', () => {
  const log = vi.fn();
  const clock = vi.spyOn(performance, 'now').mockReturnValue(100);
  const viewport = document.createElement('div');
  viewport.tabIndex = -1;
  document.body.append(viewport);
  setHostForTesting({ log } as unknown as HostBridge);
  setTraceEnabled(true);
  const trace = startTrace(viewport, createOwnerState(true, false))!;
  try {
    trace.note('release:scroll');
    clock.mockReturnValue(5099);
    trace.note('release:scroll');
    expect(log).toHaveBeenCalledTimes(1);
    viewport.focus();
    fireEvent.keyDown(viewport, { key: 'Enter' });
    fireEvent.keyDown(viewport, { key: 'a' });
    const [command] = filterCommands(getPaletteCommands(), 'save scroll trace');
    command!.run();
    expect(log).toHaveBeenCalledTimes(2);
    const data = log.mock.calls[1]![3];
    expect(data.reason).toBe('manual');
    expect(data.entries).toEqual(
      expect.arrayContaining([
        expect.arrayContaining(['focus', 'div']),
        expect.arrayContaining(['key', 'Enter']),
        expect.arrayContaining(['key', 'other']),
      ]),
    );
    expect(data.entries.flat()).not.toContain('a');
    clock.mockReturnValue(5100);
    trace.note('release:scroll');
    expect(log).toHaveBeenCalledTimes(3);
  } finally {
    trace.stop();
    viewport.remove();
    clock.mockRestore();
    setTraceEnabled(false);
    resetHostForTesting();
  }
});

it('arms already-mounted owners, stops on disable, and forgets unmounted owners', () => {
  const viewport = document.createElement('div');
  viewport.setAttribute('data-mf-chat-thread', '');
  const state = createOwnerState(true, false);
  setTraceEnabled(false);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  const unregister = observeScrollOwner(viewport, viewport, state, {
    publish: vi.fn(),
    release: vi.fn(),
    pinToBottom: vi.fn(),
  });
  try {
    expect(state.trace).toBeNull();
    setTraceEnabled(true);
    expect(state.trace).not.toBeNull();
    setTraceEnabled(false);
    expect(state.trace).toBeNull();
    setTraceEnabled(true);
    unregister();
    expect(state.trace).toBeNull();
    setTraceEnabled(false);
    setTraceEnabled(true);
    expect(state.trace).toBeNull();
  } finally {
    unregister();
    vi.unstubAllGlobals();
    setTraceEnabled(false);
  }
});

it('records large frame deltas and scoped events with opaque row ids', () => {
  const log = vi.fn();
  const viewport = document.createElement('div');
  viewport.dataset.mfChatId = 'active-chat';
  const list = document.createElement('div');
  list.dataset.testid = 'chat-message-list';
  viewport.append(list);
  let height = 900;
  Object.defineProperty(viewport, 'scrollHeight', { get: () => height });
  const append = (id: string, kind: string, rowHeight: number) => {
    const row = document.createElement('div');
    row.dataset.messageId = id;
    row.dataset.testid = kind;
    row.textContent = 'private transcript text';
    Object.defineProperty(row, 'offsetHeight', { value: rowHeight, configurable: true });
    list.append(row);
    return row;
  };
  const local = append('local:private-pending-id', 'chat-user-message', 100);
  const assistant = append('private-assistant-id', 'chat-assistant-message', 800);
  let tick: FrameRequestCallback = () => undefined;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    tick = callback;
    return 1;
  });
  setHostForTesting({ log } as unknown as HostBridge);
  setTraceEnabled(true);
  const trace = startTrace(viewport, createOwnerState(true, false))!;
  try {
    noteScrollTrace('another-chat', 'run.stopped');
    noteScrollTrace('active-chat', 'local.removed', 'local:private-pending-id');
    local.remove();
    append('private-user-id', 'chat-user-message', 35);
    Object.defineProperty(assistant, 'offsetHeight', { value: 600 });
    height = 635;
    tick(0);
    expect(saveScrollTrace()).toBe(true);
    const { entries } = log.mock.calls[0]![3];
    const detail = (kind: string) => JSON.parse(entries.find((entry: unknown[]) => entry[1] === kind)[11]);
    expect(detail('local.removed')).toEqual([opaqueTraceId('local:private-pending-id')]);
    expect(detail('rows')).toEqual({
      delta: -265,
      anchor: [opaqueTraceId('private-assistant-id'), 'assistant'],
      added: [[opaqueTraceId('private-user-id'), 'user', 35]],
      removed: [[opaqueTraceId('local:private-pending-id'), 'local', 100]],
      changed: [[opaqueTraceId('private-assistant-id'), 'assistant', -200]],
    });
    expect(JSON.stringify(entries)).not.toMatch(/private-|private transcript text|run\.stopped/);
  } finally {
    trace.stop();
    vi.unstubAllGlobals();
    setTraceEnabled(false);
    resetHostForTesting();
  }
});

function withFrames(run: (fixture: ReturnType<typeof frameFixture>) => void) {
  const fixture = frameFixture();
  try {
    run(fixture);
  } finally {
    fixture.trace.stop();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    setTraceEnabled(false);
    resetHostForTesting();
  }
}

function frameFixture() {
  const log = vi.fn();
  const clock = vi.spyOn(performance, 'now').mockReturnValue(100);
  const viewport = document.createElement('div');
  viewport.innerHTML = '<div data-testid="chat-message-list"><div data-message-id="private-row"></div></div>';
  const row = viewport.querySelector<HTMLElement>('[data-message-id]')!;
  const geometry = { height: 900, rowHeight: 800 };
  Object.defineProperties(viewport, {
    clientHeight: { value: 300 },
    scrollHeight: { get: () => geometry.height },
  });
  Object.defineProperty(row, 'offsetHeight', { get: () => geometry.rowHeight });
  viewport.scrollTop = 600;
  let tick: FrameRequestCallback = () => undefined;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    tick = callback;
    return 1;
  });
  setHostForTesting({ log } as unknown as HostBridge);
  setTraceEnabled(true);
  const trace = startTrace(viewport, createOwnerState(true, false))!;
  return { trace, clock, viewport, geometry, log, frame: () => tick(0) };
}

it('records row deltas for a transient following gap with little net growth', () => {
  withFrames(({ frame, viewport, geometry, log }) => {
    frame();
    geometry.height += 21;
    geometry.rowHeight += 21;
    viewport.scrollTop -= 58;
    frame();
    viewport.scrollTop = 621;
    frame();
    saveScrollTrace();
    const { entries } = log.mock.calls[0]![3];
    const rowDiff = entries.find((entry: unknown[]) => entry[1] === 'rows');
    expect(rowDiff).toBeDefined();
    expect(JSON.parse(rowDiff[11])).toMatchObject({
      delta: 21,
      changed: [[opaqueTraceId('private-row'), 'other', 21]],
      anchor: [opaqueTraceId('private-row'), 'other'],
    });
  });
});

it('records a large individual row delta even when viewport geometry is unchanged', () => {
  withFrames(({ frame, geometry, log }) => {
    frame();
    geometry.rowHeight += 25;
    frame();
    saveScrollTrace();
    expect(log.mock.calls[0]![3].counts).toMatchObject({ frame: 1, rows: 1 });
  });
});

it('retains activity through a minute of idle frames and caps entries while keeping counts', () => {
  withFrames(({ frame, trace, log, clock }) => {
    trace.note('sample');
    for (let index = 0; index < 3600; index++) {
      clock.mockReturnValue(100 + (index * 1000) / 60);
      frame();
    }
    saveScrollTrace();
    expect(log.mock.calls[0]![3].counts).toEqual({ sample: 1, frame: 1 });
    expect(log.mock.calls[0]![3].entries).toHaveLength(2);
    for (let index = 0; index < 4001; index++) trace.note('scroll');
    saveScrollTrace();
    expect(log.mock.calls[1]![3].entries).toHaveLength(4000);
    expect(log.mock.calls[1]![3].counts.scroll).toBe(4001);
  });
});

it('dumps a defer with a gap and rate-limits subsequent held decisions', () => {
  withFrames(({ frame, viewport, geometry, trace, clock, log }) => {
    frame();
    trace.note('defer');
    expect(log).not.toHaveBeenCalled();
    viewport.scrollTop -= 58;
    geometry.rowHeight += 21;
    trace.note('defer');
    expect(log.mock.calls[0]![3]).toMatchObject({ reason: 'defer', counts: { rows: 2 } });
    clock.mockReturnValue(5099);
    trace.note('held');
    expect(log).toHaveBeenCalledTimes(1);
    clock.mockReturnValue(5100);
    trace.note('held');
    expect(log.mock.calls[1]![3].reason).toBe('held');
  });
});
