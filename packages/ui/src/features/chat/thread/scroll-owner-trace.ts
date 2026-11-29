/**
 * An opt-in trace of the scroll owner (`use-scroll-owner.ts`), for a follow drop that only happens in the real app
 * (#519). Off by default. When on, it keeps the last few seconds of the viewport's geometry per frame, the
 * owner's observer callbacks, the reader's input, sends and every pin and release decision, and writes them as one
 * batch to the host log on the first release no reader input explains. Numbers and reason codes only, never content.
 *
 * Turn it on with the command palette (⌘K, type "scroll diagnostics"), or in a build with Web Inspector by setting
 * `localStorage['mf:scroll-owner-trace'] = '1'`. It applies to a transcript opened after the change. The batch
 * lands in the app's log (`~/.mainframe/logs/app-tauri.<date>.log`, module `scroll-owner`).
 */
import { getHost } from '@/lib/host';
import type { OwnerState } from './scroll-owner-state';

const KEY = 'mf:scroll-owner-trace';
/** About ten seconds of frames at 60 Hz, with the events between them. */
const SIZE = 900;

/** Why follow was taken back. */
export type PinReason = 'open' | 'away' | 'send' | 'button' | 'end' | 'down' | 'recover';
/** Why follow was let go. `scroll`: a move up nothing explains, with no reader input; the one the trace is for. */
export type ReleaseReason = 'wheel' | 'touch' | 'key' | 'disclosure' | 'jump' | 'away' | 'drag' | 'scroll';
type Kind =
  | 'frame'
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
}

const round = (value: number) => Math.round(value * 10) / 10;

/** Starts tracing one viewport. Returns null when the trace is off. */
export function startTrace(viewport: HTMLElement, current: OwnerState): ScrollTrace | null {
  if (!traceEnabled()) return null;
  const start = performance.now();
  /** `[ms, kind, scrollTop, scrollHeight, clientHeight, following, lowest, holding]` */
  const entries: (number | string)[][] = [];
  const counts: Record<string, number> = {};
  let frame = 0;
  let done = false;
  const note = (kind: Kind) => {
    if (done) return;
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
    ]);
    if (entries.length > SIZE) entries.shift();
    if (kind === 'release:scroll') flush(kind);
  };
  const stop = () => {
    done = true;
    cancelAnimationFrame(frame);
  };
  const flush = (reason: Kind) => {
    stop();
    getHost().log('info', 'scroll-owner', 'unexpected release', {
      reason,
      fields: ['ms', 'kind', 'scrollTop', 'scrollHeight', 'clientHeight', 'following', 'lowest', 'holding'],
      counts,
      entries,
    });
  };
  const tick = () => {
    note('frame');
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
  return { note, stop };
}
