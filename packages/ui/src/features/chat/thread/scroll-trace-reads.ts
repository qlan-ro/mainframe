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
 *
 * A commit that takes rows out and puts others in is also written down as one `ops` entry: what happened, in
 * order, from the first row leaving to the end of the task (`R` a node left, `A` a node landed, `r:` a watched
 * read, `c:` a call that may lay out). Whatever stands between an `R` and the `A`s after it ran while the content
 * was short of its rows. The footer under the viewport is watched the same way (`FR`, `FA`): its nodes change on
 * every keystroke in the composer, so a task that only touched the footer is written down only when it left the
 * position short of the bottom.
 */
import type { OwnerState } from './scroll-owner-state';

export type ReadKind = 'read' | 'call' | 'ops';
type Note = (kind: ReadKind, detail: string) => void;

interface Watcher {
  viewport: HTMLElement;
  content: HTMLElement;
  footer: HTMLElement | null;
  current: OwnerState;
  note: Note;
  last: number;
  /** A node left the content in this task: a layout now sees the rows gone and not yet their replacements. */
  armed: boolean;
  /** The calls already noted in this task, each once. */
  called: Set<string>;
  ops: string[];
}

/** Calls that may lay out, noted per task once a row has left: at most this many, each name once. */
const MAX_CALLS = 8;
const MAX_OPS = 80;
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
      mark(watcher, `${laysOut ? 'r' : 'c'}:${name}`);
      if (!laysOut) {
        if (watcher.armed && watcher.called.size < MAX_CALLS && !watcher.called.has(name)) {
          watcher.called.add(name);
          watcher.note('call', JSON.stringify([name, stack()]));
        }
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

function mark(watcher: Watcher, token: string) {
  if (watcher.armed && watcher.ops.length < MAX_OPS) watcher.ops.push(token);
}

/** "R R c:focus A" as "R2 c:focus A". */
function runs(ops: readonly string[]): string {
  const out: string[] = [];
  let count = 0;
  ops.forEach((token, index) => {
    count++;
    if (ops[index + 1] === token) return;
    out.push(count > 1 ? `${token}${count}` : token);
    count = 0;
  });
  return out.join(' ');
}

/** Where a node left or landed, as the letter that goes before `R` or `A`: the content, the footer, or neither. */
function place(watcher: Watcher, parent: Node): '' | 'F' | undefined {
  if (watcher.content.contains(parent)) return '';
  return watcher.footer?.contains(parent) ? 'F' : undefined;
}

/** A swap is worth an entry when rows landed in the content, or the footer's left the position short of the bottom. */
function worthNoting({ ops, viewport, current }: Watcher): boolean {
  if (ops.includes('A')) return true;
  if (!ops.includes('FA') || !current.following) return false;
  return viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop > 1;
}

/** A node leaves `parent`: from here to the end of the task the content or the footer may be short of its rows. */
function arm(parent: Node) {
  for (const watcher of watchers) {
    const where = place(watcher, parent);
    if (where === undefined) continue;
    if (watcher.armed) {
      mark(watcher, `${where}R`);
      continue;
    }
    watcher.armed = true;
    watcher.called = new Set();
    watcher.ops = [`${where}R`];
    queueMicrotask(() => {
      watcher.armed = false;
      // Rows that only left moved nothing a later insertion could hide.
      if (worthNoting(watcher)) watcher.note('ops', runs(watcher.ops));
    });
  }
}

function land(parent: Node) {
  for (const watcher of watchers) {
    if (!watcher.armed) continue;
    const where = place(watcher, parent);
    if (where !== undefined) mark(watcher, `${where}A`);
  }
}

type Target = Record<string, unknown>;

const setterName = (name: string) => `set${name.charAt(0).toUpperCase()}${name.slice(1)}`;

/** `writes`: the setter is watched too, as a call that may lay out. */
function wrapGetter(target: object, name: string, undo: (() => void)[], laysOut = true, writes = false) {
  const descriptor = Object.getOwnPropertyDescriptor(target, name);
  const get = descriptor?.get;
  if (!descriptor || !get || !descriptor.configurable) return;
  const set = descriptor.set;
  Object.defineProperty(target, name, {
    ...descriptor,
    get(this: unknown) {
      const value: unknown = get.call(this);
      observe(name, laysOut);
      return value;
    },
    ...(writes &&
      set && {
        set(this: unknown, value: unknown) {
          set.call(this, value);
          observe(setterName(name), false);
        },
      }),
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

const SCROLLS = ['scrollTo', 'scrollBy', 'scroll'];
const SELECTION = ['toString', 'modify', 'addRange', 'removeAllRanges', 'collapse', 'extend', 'setBaseAndExtent'];
/** The other ways to lay out, by the interface that has them: members a browser lacks are skipped. */
const CALLS: readonly (readonly [string, readonly string[]])[] = [
  ['Element', [...SCROLLS, 'scrollLeft', 'clientTop', 'clientLeft', 'scrollIntoView', 'scrollIntoViewIfNeeded']],
  ['Element', ['checkVisibility', 'getAnimations', 'computedStyleMap']],
  ['HTMLElement', ['focus', 'blur', 'outerText']],
  ['SVGElement', ['focus']],
  ['SVGGraphicsElement', ['getBBox', 'getCTM', 'getScreenCTM']],
  ['HTMLInputElement', ['select', 'setSelectionRange']],
  ['HTMLTextAreaElement', ['select', 'setSelectionRange']],
  ['Document', ['elementsFromPoint', 'caretRangeFromPoint', 'getSelection', 'execCommand', 'scrollingElement']],
  ['Selection', SELECTION],
  ['CSSStyleDeclaration', ['getPropertyValue']],
  ['MouseEvent', ['offsetX', 'offsetY']],
  ['VisualViewport', ['width', 'height', 'offsetTop', 'pageTop']],
  ['IntersectionObserver', ['takeRecords']],
];
const WINDOW_CALLS = [...SCROLLS, 'getComputedStyle', 'getSelection', 'matchMedia'];
const WINDOW_GETTERS = ['scrollX', 'scrollY', 'pageXOffset', 'pageYOffset', 'innerWidth', 'innerHeight'];

function wrapCalls(target: object | undefined, names: readonly string[], undo: (() => void)[]) {
  if (!target) return;
  for (const name of names) {
    if (Object.getOwnPropertyDescriptor(target, name)?.get) wrapGetter(target, name, undo, false);
    else wrapMethod(target, name, undo, CALL);
  }
}

function wrapAll(view: Window & typeof globalThis): () => void {
  const undo: (() => void)[] = [];
  for (const name of ELEMENT_GETTERS) wrapGetter(view.Element.prototype, name, undo, true, name === 'scrollTop');
  for (const name of HTML_GETTERS) wrapGetter(view.HTMLElement.prototype, name, undo);
  for (const name of RECT_METHODS) {
    wrapMethod(view.Element.prototype, name, undo, READ);
    wrapMethod(view.Range.prototype, name, undo, READ);
  }
  wrapMethod(view.Document.prototype, 'elementFromPoint', undo, READ);
  const interfaces = view as unknown as Record<string, { prototype?: object } | undefined>;
  for (const [name, members] of CALLS) wrapCalls(interfaces[name]?.prototype, members, undo);
  wrapCalls(view, WINDOW_CALLS, undo);
  for (const target of [view, Object.getPrototypeOf(view) as object])
    for (const name of WINDOW_GETTERS) wrapGetter(target, name, undo, false);
  const leaves = (self: unknown) => {
    if (self instanceof view.Node) arm(self);
  };
  const lands = (self: unknown) => {
    if (self instanceof view.Node) land(self);
  };
  wrapMethod(view.Node.prototype, 'removeChild', undo, { before: leaves });
  wrapMethod(view.Node.prototype, 'appendChild', undo, { before: lands });
  wrapMethod(view.Node.prototype, 'insertBefore', undo, { before: lands });
  return () => undo.reverse().forEach((step) => step());
}

/** Starts watching layout reads for one transcript; returns the function that stops. */
export function watchLayoutReads(
  viewport: HTMLElement,
  content: HTMLElement,
  current: OwnerState,
  note: Note,
  footer: HTMLElement | null = null,
) {
  const view = viewport.ownerDocument.defaultView;
  if (!view) return nothing;
  const watcher: Watcher = {
    viewport,
    content,
    footer,
    current,
    note,
    last: viewport.scrollTop,
    armed: false,
    called: new Set(),
    ops: [],
  };
  watchers.add(watcher);
  restore ??= wrapAll(view);
  return () => {
    watchers.delete(watcher);
    if (watchers.size > 0) return;
    restore?.();
    restore = null;
  };
}
