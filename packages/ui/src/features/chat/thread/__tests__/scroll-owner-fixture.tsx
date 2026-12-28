/** The scroll owner over a layout the test drives: jsdom lays nothing out. */
import { Activity, useLayoutEffect, type ReactNode } from 'react';
import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import { useScrollOwner } from '../use-scroll-owner';

/** A viewport `client` high over content `height` high, at `top`; the block the reader sees is `row` down the content. */
export const layout = { height: 2000, client: 500, top: 0, row: 0 };
export const bottom = () => layout.height - layout.client;
/** The browser keeps the position inside the content. */
export const clamp = () => {
  layout.top = Math.max(0, Math.min(bottom(), layout.top));
};
const DRIVEN: PropertyDescriptorMap = {
  clientHeight: { get: () => layout.client, configurable: true },
  scrollHeight: { get: () => layout.height, configurable: true },
  scrollTop: {
    get: () => layout.top,
    set: (value: number) => {
      layout.top = value;
      clamp();
    },
    configurable: true,
  },
};

const observers = new Set<(entries: ResizeObserverEntry[]) => void>();
/** The resize callback, in the frame the layout changed. */
export const resized = () => act(() => observers.forEach((callback) => callback([])));

/** Frame callbacks by id, so a cancelled one never runs. */
const frames = new Map<number, FrameRequestCallback>();
let nextFrame = 1;
export const pendingFrames = () => frames.size;
export const runFrame = () =>
  act(() => {
    const batch = [...frames.values()];
    frames.clear();
    batch.forEach((callback) => callback(0));
  });

/** Installs the layout, its observer and its frames around each test of the calling suite. */
export function driveLayout() {
  const originals: PropertyDescriptorMap = {};
  beforeEach(() => {
    Object.assign(layout, { height: 2000, client: 500, top: 0, row: 100 });
    observers.clear();
    frames.clear();
    for (const name of Object.keys(DRIVEN)) {
      originals[name] = Object.getOwnPropertyDescriptor(Element.prototype, name)!;
      Object.defineProperty(Element.prototype, name, DRIVEN[name]!);
    }
    vi.stubGlobal('CSS', { supports: () => true });
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      frames.set(nextFrame, callback);
      return nextFrame++;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(private readonly callback: (entries: ResizeObserverEntry[]) => void) {
          observers.add(callback);
        }
        observe() {}
        unobserve() {}
        disconnect() {
          observers.delete(this.callback);
        }
      },
    );
  });
  afterEach(() => {
    Object.defineProperties(Element.prototype, originals);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
}

type Owner = ReturnType<typeof useScrollOwner>;
interface HarnessProps {
  thread?: string;
  away?: boolean;
  openAt?: 'tail' | 'top';
  children?: (controller: Owner['controller']) => ReactNode;
}
export let owner: Owner;
export let viewport: HTMLElement;
/** The owner's relative corrections, which keep the wheel input in flight. */
export let scrolledBy: number[];
let view: ReturnType<typeof render>;

function Harness({ thread = 'thread', away, openAt, children }: HarnessProps) {
  const scrollOwner = useScrollOwner(thread, 'chat', { away, openAt });
  const { setViewport, setContent, setFooter, controller } = scrollOwner;
  useLayoutEffect(() => {
    owner = scrollOwner;
  });
  return (
    <div ref={setViewport} data-testid="viewport" data-mf-chat-thread data-mf-chat-id="chat" tabIndex={-1}>
      <div ref={setContent} data-testid="content">
        <p>Read</p>
        <button aria-expanded="false" data-testid="trigger" />
        {children?.(controller)}
      </div>
      <div ref={setFooter} data-testid="footer">
        <p>Task</p>
      </div>
    </div>
  );
}

const stage = (props: HarnessProps, mode: 'visible' | 'hidden' = 'visible') => (
  <Activity mode={mode}>
    <Harness {...props} />
  </Activity>
);
/** Another chat opens and this one is kept behind it, then it comes back. */
export const putAway = () => view.rerender(stage({}, 'hidden'));
export const comeBack = () => view.rerender(stage({}));

export function mountOwner(props: HarnessProps = {}) {
  view = render(stage(props));
  viewport = view.getByTestId('viewport');
  const row = viewport.querySelector('p')!;
  scrolledBy = [];
  viewport.scrollBy = ((by: ScrollToOptions) => {
    scrolledBy.push(by.top!);
    viewport.scrollTop += by.top!;
  }) as typeof viewport.scrollBy;
  viewport.getBoundingClientRect = () => ({ top: 0, left: 0, width: 800, height: layout.client }) as DOMRect;
  view.getByTestId('content').getBoundingClientRect = () => ({ top: -layout.top }) as DOMRect;
  row.getBoundingClientRect = () => ({ top: layout.row - layout.top }) as DOMRect;
  view.getByTestId('footer').querySelector('p')!.getBoundingClientRect = () => ({ top: layout.client }) as DOMRect;
  document.elementFromPoint = () => row;
  return view;
}
export const rerenderOwner = (props: HarnessProps) => view.rerender(stage(props));

export const following = () => owner.controller.isFollowing();
export const wheel = (deltaY: number) => fireEvent.wheel(viewport, { deltaY });
export const scrollTo = (top: number) => {
  layout.top = top;
  fireEvent.scroll(viewport);
};
export const grow = (by = 100) => {
  layout.height += by;
  resized();
};
/** One commit in the rows or the footer with the layout it leaves; the owner hears of it in a microtask. */
export const commit = (where: 'content' | 'footer', next: Partial<typeof layout>, { remove = false } = {}) =>
  act(async () => {
    const element = view.getByTestId(where);
    if (remove) element.firstElementChild!.remove();
    element.append(document.createElement('span'));
    Object.assign(layout, next);
  });
