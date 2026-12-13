/** Opt-in plain transcript diagnostics. Enable from ⌘K, then type >scroll. */
import { getHost } from '@/lib/host';
import type { OwnerState } from './scroll-owner-state';

import { listenForTraceEvents, type TraceEventKind } from './scroll-trace-events';
import { watchMotion, type MotionKind } from './scroll-trace-motion';
import { watchLayoutReads, type ReadKind } from './scroll-trace-reads';
import { ROW_CHANGE_PX, trackTraceRows } from './scroll-trace-rows';

const owners = new Set<(enabled: boolean) => void>();

export const hasScrollTraceOwner = () => owners.size > 0;

export function registerTraceOwner(
  viewport: HTMLElement,
  content: HTMLElement,
  current: OwnerState,
  footer: HTMLElement | null = null,
) {
  const toggle = (enabled: boolean) => {
    if (enabled) current.trace ??= startTrace(viewport, current, content, footer);
    else {
      current.trace?.stop();
      current.trace = null;
    }
  };
  owners.add(toggle);
  toggle(traceEnabled());
  return () => {
    owners.delete(toggle);
    toggle(false);
  };
}

const KEY = 'mf:scroll-owner-trace';
const SIZE = 4000;

/** Why follow was taken back. */
export type PinReason = 'open' | 'away' | 'send' | 'button' | 'end' | 'down' | 'recover';
/** Why follow was let go. */
export type ReleaseReason =
  'wheel' | 'touch' | 'key' | 'disclosure' | 'jump' | 'away' | 'drag' | 'selection' | 'scroll';
type Kind =
  | 'frame'
  | 'key'
  | 'focus'
  | 'follow:layout'
  | 'resize'
  | 'held'
  | 'scroll'
  | 'clamp'
  | 'defer'
  | 'sample'
  | 'sample:left'
  | 'footer'
  | 'footer:left'
  | 'press'
  | 'lift'
  | `pin:${PinReason}`
  | `release:${ReleaseReason}`;

export interface ScrollTrace {
  note: (kind: Kind) => void;
  stop: () => void;
}

export function traceEnabled(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export function setTraceEnabled(on: boolean) {
  try {
    if (on) localStorage.setItem(KEY, '1');
    else localStorage.removeItem(KEY);
  } catch {
    // Storage unavailable: the trace stays off.
  }
  for (const toggle of owners) toggle(on);
}

const AUTO_INTERVAL_MS = 5000;
const SEND_WINDOW_MS = 3000;
const DRIFT_PX = 48;
const round = (value: number) => Math.round(value * 10) / 10;
const manualSaves = new Set<() => void>();
const navigationKeys = new Set([
  'Enter',
  'PageUp',
  'PageDown',
  'Home',
  'End',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Tab',
  'Escape',
  'Backspace',
  'Delete',
]);

export function saveScrollTrace(): boolean {
  for (const save of manualSaves) save();
  return manualSaves.size > 0;
}

function traceBuffer(viewport: HTMLElement, current: OwnerState) {
  const start = performance.now();
  const entries: (number | string)[][] = [];
  let next = 0;
  const counts: Record<string, number> = {};
  let decision: Kind | 'none' = 'none';
  const note = (kind: Kind | TraceEventKind | ReadKind | MotionKind | 'rows', detail = '') => {
    if (/^(pin:|release:|follow:|resize$|held$|clamp$|defer$)/.test(kind)) decision = kind as Kind;
    counts[kind] = (counts[kind] ?? 0) + 1;
    // Built before it is stored: reading the position can itself note a layout read (`scroll-trace-reads.ts`), and
    // that entry must land before this one, not under it.
    const entry = [
      round(performance.now() - start),
      kind,
      round(viewport.scrollTop),
      viewport.scrollHeight,
      viewport.clientHeight,
      current.following ? 1 : 0,
      round(current.lowest),
      current.recovery ? 1 : 0,
      round(viewport.getBoundingClientRect().height),
      viewport.ownerDocument.activeElement?.localName ?? 'none',
      decision,
      detail || 'none',
    ];
    entries[next] = entry;
    next = (next + 1) % SIZE;
  };
  const flush = (reason: string) => {
    getHost().log('info', 'scroll-owner', 'scroll trace', {
      reason,
      scroller: viewport.dataset.transcriptScroller ?? 'plain',
      fields: [
        'ms',
        'kind',
        'scrollTop',
        'scrollHeight',
        'clientHeight',
        'following',
        'lowest',
        'holding',
        'viewportHeight',
        'activeTag',
        'decision',
        'detail',
      ],
      counts: { ...counts },
      entries: entries.length < SIZE ? entries.slice() : [...entries.slice(next), ...entries.slice(0, next)],
    });
  };
  return { note, flush };
}

function listenForTraceInput(doc: Document, note: ReturnType<typeof traceBuffer>['note']) {
  const key = (event: KeyboardEvent) =>
    note('key', navigationKeys.has(event.key) ? event.key : event.key === ' ' ? 'Space' : 'other');
  const focus = (event: FocusEvent) => {
    if (event.target instanceof Element) note('focus', event.target.localName);
  };
  doc.addEventListener('keydown', key, true);
  doc.addEventListener('focusin', focus, true);
  return () => {
    doc.removeEventListener('keydown', key, true);
    doc.removeEventListener('focusin', focus, true);
  };
}

function bottomGap(viewport: HTMLElement) {
  return Math.max(0, viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop);
}

function traceFrames(viewport: HTMLElement, current: OwnerState, record: (kind: Kind) => void) {
  let previous: readonly number[] = [];
  let previousGap = bottomGap(viewport);
  return () => {
    const geometry = [
      viewport.scrollTop,
      viewport.scrollHeight,
      viewport.clientHeight,
      Number(current.following),
      Number(Boolean(current.recovery)),
    ];
    if (geometry.some((value, index) => value !== previous[index])) {
      record('frame');
      previous = geometry;
    }
    const gap = bottomGap(viewport);
    const opened = current.following && gap - previousGap > ROW_CHANGE_PX;
    previousGap = gap;
    return opened;
  };
}

function rateLimitDumps(flush: (reason: string) => void) {
  let lastDump = -Infinity;
  return (reason: string, now: number) => {
    if (now - lastDump < AUTO_INTERVAL_MS) return;
    lastDump = now;
    flush(reason);
  };
}

export function startTrace(
  viewport: HTMLElement,
  current: OwnerState,
  content = viewport,
  footer: HTMLElement | null = null,
): ScrollTrace | null {
  if (!traceEnabled()) return null;
  const buffer = traceBuffer(viewport, current);
  const readRows = trackTraceRows(content, viewport);
  const sampleRows = (force: boolean) => {
    const rows = readRows(viewport.scrollHeight, force);
    if (rows) buffer.note('rows', JSON.stringify(rows));
  };
  const sampleFrame = traceFrames(viewport, current, buffer.note);
  const stopEvents = listenForTraceEvents(() => viewport.dataset.mfChatId, buffer.note);
  const stopReads = watchLayoutReads(viewport, content, current, buffer.note, footer);
  const autoDump = rateLimitDumps(buffer.flush);
  const motion = watchMotion(viewport, current, buffer.note, () => autoDump('jump', performance.now()));
  let lastSend = -Infinity;
  let drifted = false;
  const note = (kind: Kind) => {
    buffer.note(kind);
    motion.seen();
    if (kind === 'resize' || kind === 'held' || kind === 'scroll') motion.sample(kind);
    const now = performance.now();
    if (kind === 'defer' || kind === 'held') {
      sampleRows(true);
      if (bottomGap(viewport) > ROW_CHANGE_PX) autoDump(kind, now);
    }
    if (kind === 'pin:send') lastSend = now;
    if (!kind.startsWith('release:')) return;
    drifted = false;
    if (kind === 'release:scroll' || now - lastSend <= SEND_WINDOW_MS) autoDump(kind, now);
  };
  const tick = () => {
    motion.frame();
    sampleRows(sampleFrame());
    motion.seen();
    const drift = current.following && viewport.clientHeight > 0 && bottomGap(viewport) > DRIFT_PX;
    if (drift && drifted && !current.recovery) autoDump('follow:drift', performance.now());
    drifted = drift;
    frame = requestAnimationFrame(tick);
  };
  const save = () => buffer.flush('manual');
  manualSaves.add(save);
  const stopInput = listenForTraceInput(viewport.ownerDocument, buffer.note);
  let frame = requestAnimationFrame(tick);
  return {
    note,
    stop: () => {
      manualSaves.delete(save);
      stopEvents();
      stopReads();
      stopInput();
      motion.stop();
      cancelAnimationFrame(frame);
    },
  };
}
