// @vitest-environment jsdom
/**
 * The scroll owner against a move up nothing explains, made while the content grew (#519). Recorded in WKWebView
 * (production bundle, mock daemon) 124 ms after a queued send's re-pin: the reply grew by 68 px and the position moved
 * 56 px up, below every sampled bottom, with no input and a steady footer. The owner waits until the next frame has
 * passed, holding follow writes, and pins again unless reader input, a held pointer, a jump or a pin decides first.
 */
import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HostBridge } from '@qlan-ro/mainframe-types';
import { ACTIVITY_JUMP_EVENT } from '@/features/session-panel/activity-source';
import { resetHostForTesting, setHostForTesting } from '@/lib/host';
import { emitUserSent } from '../../controller/user-sent';
import { useScrollOwner } from '../use-scroll-owner';
import { setTraceEnabled } from '../scroll-owner-trace';

let resize: () => void = () => undefined;
class FakeResizeObserver {
  constructor(callback: () => void) {
    resize = callback;
  }
  observe() {}
  disconnect() {}
}

/** The recorded geometry just before the move: following, at the bottom (9298 - 428). */
const layout = { height: 9298, client: 428, top: 0 };
const clamp = () => {
  layout.top = Math.max(0, Math.min(layout.height - layout.client, layout.top));
};
const DRIVEN = {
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

let owner: ReturnType<typeof useScrollOwner>;
function Harness() {
  owner = useScrollOwner('thread', 'chat');
  return (
    <div ref={owner.setViewport} data-testid="viewport" data-mf-chat-thread data-mf-chat-id="chat" tabIndex={-1}>
      <div ref={owner.setContent}>
        <p>Read</p>
      </div>
    </div>
  );
}

/** Frame callbacks by id, so a cancelled one never runs and ids are never reused. */
let frames = new Map<number, FrameRequestCallback>();
let nextFrame = 1;
const runFrame = () =>
  act(() => {
    const batch = [...frames];
    frames = new Map();
    batch.forEach(([, callback]) => callback(0));
  });

let viewport: HTMLElement;
let unmount: () => void;
const following = () => owner.controller.isFollowing();
const bottomGap = () => layout.height - layout.client - layout.top;
const resized = () => act(() => resize());
/** The +124 ms frame: the reply grows 68 px and WebKit leaves the position 56 px up, before the resize callback. */
function growthMovesUp() {
  layout.height += 68;
  layout.top -= 56;
  fireEvent.scroll(viewport);
}

const originals: PropertyDescriptorMap = {};
beforeEach(() => {
  frames = new Map();
  nextFrame = 1;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.set(nextFrame, callback);
    return nextFrame++;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  for (const name of Object.keys(DRIVEN))
    originals[name] = Object.getOwnPropertyDescriptor(Element.prototype, name) ?? {
      value: undefined,
      configurable: true,
    };
  Object.defineProperties(Element.prototype, DRIVEN);
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
  Object.assign(layout, { height: 9298, client: 428, top: 0 });
  const view = render(<Harness />);
  viewport = view.getByTestId('viewport');
  unmount = view.unmount;
});
afterEach(() => {
  Object.defineProperties(Element.prototype, originals);
  vi.unstubAllGlobals();
  setTraceEnabled(false);
  resetHostForTesting();
});

describe('a move up while the content grew, with no input (#519)', () => {
  it('keeps following, holds follow writes until the next frame has passed, then pins again', () => {
    expect(layout.top).toBe(8870);
    growthMovesUp();
    expect(layout.top).toBe(8814);
    expect(following()).toBe(true);
    // The resize callback for that growth comes next: it must not write while late input may still arrive.
    resized();
    expect(layout.top).toBe(8814);
    runFrame();
    expect(layout.top).toBe(8814);
    runFrame();
    expect(following()).toBe(true);
    expect(owner.isPinned()).toBe(true);
    expect(bottomGap()).toBe(0);
    layout.height += 40;
    resized();
    expect(bottomGap()).toBe(0);
  });

  it('releases at once when nothing changed the layout (a reader, or a programmatic jump)', () => {
    layout.top -= 56;
    fireEvent.scroll(viewport);
    expect(following()).toBe(false);
    expect(frames.size).toBe(0);
  });
});

describe('reader input in the deferral window wins', () => {
  /** Defers, gives `input` inside the window, then runs the window out: the position must stay where it was. */
  function inWindow(input: () => void) {
    growthMovesUp();
    resized();
    input();
    expect(following()).toBe(false);
    runFrame();
    runFrame();
    layout.height += 40;
    resized();
    expect(layout.top).toBe(8814);
    expect(following()).toBe(false);
  }

  it('a late upward wheel event (WebKit delivers it after its threaded scroll)', () => {
    inWindow(() => fireEvent.wheel(viewport, { deltaY: -40 }));
  });

  it('a touch that drags the content down', () => {
    inWindow(() => {
      fireEvent.touchStart(viewport, { touches: [{ clientY: 100 }] });
      fireEvent.touchMove(viewport, { touches: [{ clientY: 160 }] });
    });
  });

  it('a scroll key', () => {
    inWindow(() => fireEvent.keyDown(viewport, { key: 'PageUp' }));
  });

  it('a pointer going down in the viewport (a selection drag starting)', () => {
    inWindow(() => fireEvent.pointerDown(viewport.querySelector('p')!));
    fireEvent.pointerUp(window);
  });

  it('an activity jump', () => {
    inWindow(() =>
      window.dispatchEvent(
        new CustomEvent(ACTIVITY_JUMP_EVENT, { detail: { chatId: 'chat', source: { activityId: 'a1' } } }),
      ),
    );
  });

  it('a Find hit (Find announces its jump the same way)', () => {
    inWindow(() =>
      window.dispatchEvent(
        new CustomEvent(ACTIVITY_JUMP_EVENT, { detail: { chatId: 'chat', source: { messageId: 'm1' } } }),
      ),
    );
  });
});

describe('a held pointer', () => {
  it('releases at once on a move up with growth: a selection dragged above the viewport', () => {
    fireEvent.pointerDown(viewport.querySelector('p')!);
    growthMovesUp();
    expect(following()).toBe(false);
    expect(frames.size).toBe(0);
    fireEvent.pointerUp(window);
  });
});

it('drops a pending recovery when the viewport goes away', () => {
  growthMovesUp();
  unmount();
  expect(frames.size).toBe(0);
});

describe('the opt-in trace', () => {
  function withHost() {
    const log = vi.fn();
    setHostForTesting({ log } as unknown as HostBridge);
    return log;
  }

  it('writes one batch of numbers and reason codes on the first release nothing explains', () => {
    unmount();
    setTraceEnabled(true);
    const log = withHost();
    Object.assign(layout, { height: 9298, client: 428, top: 0 });
    viewport = render(<Harness />).getByTestId('viewport');
    expect(log).not.toHaveBeenCalled();
    layout.top -= 100;
    fireEvent.scroll(viewport);
    layout.top -= 100;
    fireEvent.scroll(viewport);
    expect(log).toHaveBeenCalledTimes(1);
    const [level, module, , data] = log.mock.calls[0]!;
    expect([level, module]).toEqual(['info', 'scroll-owner']);
    expect(data.reason).toBe('release:scroll');
    const kinds = data.entries.map((entry: unknown[]) => entry[1]);
    expect(kinds).toEqual(expect.arrayContaining(['scroll', 'release:scroll']));
    const plain = (value: unknown) => typeof value === 'number' || /^[a-z:]+$/.test(String(value));
    for (const entry of data.entries as unknown[][]) {
      // A layout read (`scroll-trace-reads.ts`) adds the accessor's name and its code location, and nothing else.
      const read = entry[1] === 'read' || entry[1] === 'call';
      const ops = entry[1] === 'ops';
      expect(entry.slice(0, read || ops ? -1 : undefined).every(plain)).toBe(true);
      // What ran in a commit that swapped rows: letters and accessor names, in order.
      if (ops) expect(String(entry[entry.length - 1])).toMatch(/^[\w: ]+$/);
      if (!read) continue;
      const detail = JSON.parse(String(entry[entry.length - 1])) as unknown[];
      expect(detail.slice(0, -1).every((value) => typeof value === 'number' || /^[A-Za-z]+$/.test(String(value)))).toBe(
        true,
      );
      expect(String(detail[detail.length - 1])).toMatch(/^[\w$.<>@:() [\]-]*$/);
    }
  });

  function withTracedViewport() {
    unmount();
    setTraceEnabled(true);
    const log = withHost();
    viewport = render(<Harness />).getByTestId('viewport');
    return log;
  }

  it('dumps a reader release after a queued send', () => {
    const log = withTracedViewport();
    act(() => emitUserSent(['thread']));
    fireEvent.wheel(viewport, { deltaY: -100 });
    expect(log).toHaveBeenCalledWith(
      'info',
      'scroll-owner',
      expect.any(String),
      expect.objectContaining({ reason: 'release:wheel' }),
    );
  });

  it('ignores a reader release outside the send window', () => {
    const log = withTracedViewport();
    const clock = vi.spyOn(performance, 'now').mockReturnValue(100);
    try {
      act(() => emitUserSent(['thread']));
      clock.mockReturnValue(3101);
      fireEvent.wheel(viewport, { deltaY: -100 });
      expect(log).not.toHaveBeenCalled();
    } finally {
      clock.mockRestore();
    }
  });

  it('waits a frame for a re-pin and dumps only sustained drift beyond 48 px', () => {
    const log = withTracedViewport();
    layout.top -= 48;
    runFrame();
    runFrame();
    expect(log).not.toHaveBeenCalled();
    layout.top -= 1;
    runFrame();
    owner.pinToBottom();
    runFrame();
    expect(log).not.toHaveBeenCalled();
    layout.top -= 49;
    runFrame();
    expect(log).not.toHaveBeenCalled();
    runFrame();
    expect(log).toHaveBeenCalledWith(
      'info',
      'scroll-owner',
      expect.any(String),
      expect.objectContaining({ reason: 'follow:drift' }),
    );
  });

  it('stays off by default', () => {
    const log = withHost();
    layout.top -= 100;
    fireEvent.scroll(viewport);
    expect(following()).toBe(false);
    expect(log).not.toHaveBeenCalled();
  });
});
