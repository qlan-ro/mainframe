/**
 * Opt-in diagnostic (part of `scroll-owner-trace.ts`): which layout read first sees the transcript's position
 * moved up while the owner follows the bottom.
 *
 * The browser moves the position when it lays out, and it lays out when something reads layout. A row that is
 * removed and built again in one commit leaves the position short by the removed height, so some layout ran
 * between the removal and the insertion. The entry's own geometry says which layout it was (the content height
 * with the rows gone, or the final one), `armed` says whether a row had been removed in this task, and the stack
 * says who read. Stacks are code locations only.
 *
 * While the trace is on, the layout accessors below are wrapped on their prototypes. Each wrapper calls the
 * original first, so the extra position read never forces a layout the caller did not already force.
 */
import type { OwnerState } from './scroll-owner-state';

export type ReadKind = 'read' | 'call';
type Note = (kind: ReadKind, detail: string) => void;

interface Watcher {
  viewport: HTMLElement;
  content: HTMLElement;
  current: OwnerState;
  note: Note;
  last: number;
  /** A node left the content in this task: a layout now sees the rows gone and not yet their replacements. */
  armed: boolean;
  calls: number;
}

/** Calls that may lay out, noted per task once a row has left: at most this many. */
const MAX_CALLS = 6;
const FRAMES = 8;

const watchers = new Set<Watcher>();
let restore: (() => void) | null = null;
let busy = false;

/** One frame as a code location: the function's name and `file:line:column`, with no directory and nothing else. */
const frame = (line: string) =>
  line
    .trim()
    .replace(/^at /, '')
    .replace(/[^\s(@]*\//g, '')
    .replace(/[^\w$.<>@:() [\]-]/g, '');

/** The caller's stack: the header line some engines add and this module's own three frames are left out. */
function stack(): string {
  return (new Error().stack ?? '')
    .split('\n')
    .filter((line) => !/^\w*Error\b/.test(line.trim()))
    .slice(3, 3 + FRAMES)
    .map(frame)
    .join(' < ')
    .slice(0, 900);
}

function observe(name: string, laysOut: boolean) {
  if (busy) return;
  busy = true;
  try {
    for (const watcher of watchers) {
      if (!laysOut) {
        if (watcher.armed && watcher.calls++ < MAX_CALLS) watcher.note('call', JSON.stringify([name, stack()]));
        continue;
      }
      const top = watcher.viewport.scrollTop;
      const drop = watcher.last - top;
      watcher.last = top;
      if (drop > 1 && watcher.current.following && watcher.viewport.clientHeight > 0)
        watcher.note('read', JSON.stringify([name, Math.round(drop), Number(watcher.armed), stack()]));
    }
  } finally {
    busy = false;
  }
}

function arm(parent: Node) {
  for (const watcher of watchers) {
    if (watcher.armed || !watcher.content.contains(parent)) continue;
    watcher.armed = true;
    watcher.calls = 0;
    queueMicrotask(() => {
      watcher.armed = false;
    });
  }
}

type Target = Record<string, unknown>;

function wrapGetter(target: object, name: string, undo: (() => void)[]) {
  const descriptor = Object.getOwnPropertyDescriptor(target, name);
  const get = descriptor?.get;
  if (!descriptor || !get || !descriptor.configurable) return;
  Object.defineProperty(target, name, {
    ...descriptor,
    get(this: unknown) {
      const value: unknown = get.call(this);
      observe(name, true);
      return value;
    },
  });
  undo.push(() => Object.defineProperty(target, name, descriptor));
}

/** `hook` runs before the original when it takes the receiver (a removal), after it otherwise. */
function wrapMethod(
  target: object,
  name: string,
  undo: (() => void)[],
  hook: { before?: (self: unknown) => void; laysOut?: boolean },
) {
  const original = (target as Target)[name];
  if (typeof original !== 'function') return;
  const own = Object.prototype.hasOwnProperty.call(target, name);
  (target as Target)[name] = function (this: unknown, ...args: unknown[]) {
    hook.before?.(this);
    const value: unknown = (original as (...values: unknown[]) => unknown).apply(this, args);
    if (hook.laysOut !== undefined) observe(name, hook.laysOut);
    return value;
  };
  undo.push(() => {
    if (own) (target as Target)[name] = original;
    else delete (target as Target)[name];
  });
}

const ELEMENT_GETTERS = ['scrollTop', 'scrollHeight', 'scrollWidth', 'clientHeight', 'clientWidth'];
const HTML_GETTERS = ['offsetHeight', 'offsetWidth', 'offsetTop', 'offsetLeft', 'offsetParent', 'innerText'];
const RECT_METHODS = ['getBoundingClientRect', 'getClientRects'];
const nothing = () => undefined;
const READ = { laysOut: true };
/** Lays out only sometimes, so no position is read after it: noted once a row has left. */
const CALL = { laysOut: false };

function wrapAll(view: Window & typeof globalThis): () => void {
  const undo: (() => void)[] = [];
  for (const name of ELEMENT_GETTERS) wrapGetter(view.Element.prototype, name, undo);
  for (const name of HTML_GETTERS) wrapGetter(view.HTMLElement.prototype, name, undo);
  for (const name of RECT_METHODS) {
    wrapMethod(view.Element.prototype, name, undo, READ);
    wrapMethod(view.Range.prototype, name, undo, READ);
  }
  wrapMethod(view.Document.prototype, 'elementFromPoint', undo, READ);
  wrapMethod(view.HTMLElement.prototype, 'focus', undo, CALL);
  wrapMethod(view.Element.prototype, 'scrollIntoView', undo, CALL);
  wrapMethod(view, 'getComputedStyle', undo, CALL);
  wrapMethod(view.Node.prototype, 'removeChild', undo, {
    before: (self) => {
      if (self instanceof view.Node) arm(self);
    },
  });
  return () => undo.reverse().forEach((step) => step());
}

/** Starts watching layout reads for one transcript; returns the function that stops. */
export function watchLayoutReads(viewport: HTMLElement, content: HTMLElement, current: OwnerState, note: Note) {
  const view = viewport.ownerDocument.defaultView;
  if (!view) return nothing;
  const watcher: Watcher = { viewport, content, current, note, last: viewport.scrollTop, armed: false, calls: 0 };
  watchers.add(watcher);
  restore ??= wrapAll(view);
  return () => {
    watchers.delete(watcher);
    if (watchers.size > 0) return;
    restore?.();
    restore = null;
  };
}
