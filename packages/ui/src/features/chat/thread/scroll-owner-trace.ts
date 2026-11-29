/** Opt-in plain transcript diagnostics. Enable from ⌘K, then type >scroll. */
import { getHost } from '@/lib/host';
import type { OwnerState } from './scroll-owner-state';

import { listenForTraceEvents, type TraceEventKind } from './scroll-trace-events';
import { trackTraceRows } from './scroll-trace-rows';

const owners = new Set<(enabled: boolean) => void>();

export const hasScrollTraceOwner = () => owners.size > 0;

export function registerTraceOwner(viewport: HTMLElement, content: HTMLElement, current: OwnerState) {
  const toggle = (enabled: boolean) => {
    if (enabled) current.trace ??= startTrace(viewport, current, content);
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
/** About ten seconds of frames at 60 Hz, with the events between them. */
const SIZE = 900;

/** Why follow was taken back. */
export type PinReason = 'open' | 'away' | 'send' | 'button' | 'end' | 'down' | 'recover';
/** Why follow was let go. */
export type ReleaseReason = 'wheel' | 'touch' | 'key' | 'disclosure' | 'jump' | 'away' | 'drag' | 'scroll';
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
  const counts: Record<string, number> = {};
  let decision: Kind | TraceEventKind | 'rows' | 'none' = 'none';
  const note = (kind: Kind | TraceEventKind | 'rows', detail = '') => {
    if (/^(pin:|release:|follow:|resize$|held$|clamp$|defer$)/.test(kind)) decision = kind;
    counts[kind] = (counts[kind] ?? 0) + 1;
    entries.push([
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
    ]);
    if (entries.length > SIZE) entries.shift();
  };
  const flush = (reason: string) => {
    getHost().log('info', 'scroll-owner', 'scroll trace', {
      reason,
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
      entries: entries.slice(),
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

export function startTrace(viewport: HTMLElement, current: OwnerState, content = viewport): ScrollTrace | null {
  if (!traceEnabled()) return null;
  const buffer = traceBuffer(viewport, current);
  const readRows = trackTraceRows(content, viewport.scrollHeight);
  const stopEvents = listenForTraceEvents(() => viewport.dataset.mfChatId, buffer.note);
  let lastDump = -Infinity;
  let lastSend = -Infinity;
  let drifted = false;
  const autoDump = (reason: string, now: number) => {
    if (now - lastDump < AUTO_INTERVAL_MS) return;
    lastDump = now;
    buffer.flush(reason);
  };
  const note = (kind: Kind) => {
    buffer.note(kind);
    const now = performance.now();
    if (kind === 'pin:send') lastSend = now;
    if (!kind.startsWith('release:')) return;
    drifted = false;
    if (kind === 'release:scroll' || now - lastSend <= SEND_WINDOW_MS) autoDump(kind, now);
  };
  const tick = () => {
    buffer.note('frame');
    const { clientHeight, scrollHeight, scrollTop } = viewport;
    const rows = readRows(scrollHeight);
    if (rows) buffer.note('rows', JSON.stringify(rows));
    const drift = current.following && clientHeight > 0 && scrollHeight - clientHeight - scrollTop > DRIFT_PX;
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
      stopInput();
      cancelAnimationFrame(frame);
    },
  };
}
