// @vitest-environment jsdom
/**
 * The scroll owner against position changes the reader did not make: a layout between React's commit and the
 * frame (#519), and content shrinking below a reader who once scrolled down (#521). The sequences are the ones
 * the transcript list rig recorded in WKWebView (`R-send` with a forced layout, `R-read-tail`).
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useUiPrefs } from '@/store/ui-prefs';
import { TurnFixture, assistant, bash, running, text, user } from '../../messages/turn/__tests__/fixtures';
import { DOWN_INTENT_MS, useScrollOwner } from '../use-scroll-owner';

const resizeObservers = new Set<() => void>();
class FakeResizeObserver {
  constructor(private readonly callback: () => void) {
    resizeObservers.add(callback);
  }
  observe() {}
  disconnect() {
    resizeObservers.delete(this.callback);
  }
}

/** A viewport `client` high over content `height` high; the browser clamps the position to the content. */
const layout = { height: 2000, client: 500, top: 0 };
const clamp = () => {
  layout.top = Math.max(0, Math.min(layout.height - layout.client, layout.top));
};
let owner: ReturnType<typeof useScrollOwner>;
let viewport: HTMLElement;
let view: ReturnType<typeof render>;

vi.mock('../../messages/AssistantForkAction', () => ({ AssistantForkAction: () => null }));

const prompt = user('Go', 'fold-user');
const finished = assistant([bash('fold-step', 'ls'), text('Done.')], 'fold-answer');
const active = assistant([bash('fold-step', 'ls', running)], 'fold-answer', { running: true });

function Harness({ turn }: { turn?: 'running' | 'done' }) {
  owner = useScrollOwner('thread', 'chat');
  return (
    <div ref={owner.setViewport} data-testid="viewport" tabIndex={-1}>
      <div ref={owner.setContent} data-testid="content">
        <p>Read</p>
        {turn && (
          <TurnFixture
            rootId="scroll-fold"
            messages={[prompt, turn === 'running' ? active : finished]}
            scroll={owner.controller}
            isRunning={turn === 'running'}
          />
        )}
      </div>
      <div ref={owner.setFooter} data-testid="footer">
        <div data-testid="footer-field" />
      </div>
    </div>
  );
}

const originals: PropertyDescriptorMap = {};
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

const following = () => owner.controller.isFollowing();
const bottomGap = () => layout.height - layout.client - layout.top;
const resized = () => act(() => resizeObservers.forEach((callback) => callback()));
/** Rows change to `height` (the owner's mutation observer samples the content height in a microtask). */
async function rowsChange(height: number) {
  layout.height = height;
  await act(async () => {
    viewport.querySelector('[data-testid="content"]')!.append(document.createElement('span'));
    await Promise.resolve();
  });
}
/** The footer under the viewport changes and the viewport is `client` high (sampled in a microtask, as rows are). */
async function footerChanges(client: number) {
  layout.client = client;
  await act(async () => {
    viewport.querySelector('[data-testid="footer"]')!.append(document.createElement('span'));
    await Promise.resolve();
  });
}
/** An autosizing field in the footer sets its height and the viewport is `client` high (a `style` mutation only). */
async function footerFieldResizes(client: number) {
  layout.client = client;
  await act(async () => {
    viewport.querySelector<HTMLElement>('[data-testid="footer-field"]')!.style.height = `${700 - client}px`;
    await Promise.resolve();
  });
}
let now = 1000;

beforeEach(() => {
  for (const name of Object.keys(DRIVEN))
    originals[name] = Object.getOwnPropertyDescriptor(Element.prototype, name) ?? {
      value: undefined,
      configurable: true,
    };
  Object.defineProperties(Element.prototype, DRIVEN);
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  Object.assign(layout, { height: 2000, client: 500, top: 0 });
  now = 1000;
  view = render(<Harness />);
  viewport = view.getByTestId('viewport');
});
afterEach(() => {
  Object.defineProperties(Element.prototype, originals);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a layout the resize callback has not seen yet (#519)', () => {
  it('keeps following when the browser clamped the position as the composer cleared and the prompt landed', () => {
    expect(layout.top).toBe(1500);
    // The composer shrinks by 100 and the prompt row adds 129; something reads layout before the frame, and
    // WebKit clamps against the content as it was: the position drops by the composer's 100.
    layout.client = 600;
    layout.height = 2129;
    layout.top = 1400;
    fireEvent.scroll(viewport);
    expect(following()).toBe(true);
    expect(bottomGap()).toBe(0);
    layout.height += 50;
    resized();
    expect(bottomGap()).toBe(0);
  });

  it('stays at the tail as the progress indicator collapses under streaming text and comes back', async () => {
    view.rerender(<Harness turn="running" />);
    resized();
    expect(bottomGap()).toBe(0);
    // Text streams: the indicator's line (36 px) leaves the bottom of the content and the browser clamps.
    layout.height -= 36;
    clamp();
    await rowsChange(layout.height);
    fireEvent.scroll(viewport);
    expect(following()).toBe(true);
    expect(bottomGap()).toBe(0);
    // A step comes: the line is back and the tail is followed down to it.
    layout.height += 36;
    resized();
    expect(following()).toBe(true);
    expect(bottomGap()).toBe(0);
  });

  it('follows expanded steps as they grow and stays at the tail when the turn folds', () => {
    useUiPrefs.setState({ showRunningSteps: true, finishedWork: 'fold' });
    view.rerender(<Harness turn="running" />);
    // The running turn has no record: its steps show as they come.
    expect(screen.queryByTestId(/^chat-work-toggle-/)).toBeNull();
    layout.height = 2300;
    resized();
    expect(bottomGap()).toBe(0);

    layout.height = 1800;
    view.rerender(<Harness turn="done" />);
    expect(screen.getByTestId(/^chat-work-toggle-/)).toHaveAttribute('aria-expanded', 'false');
    clamp();
    fireEvent.scroll(viewport);
    expect(following()).toBe(true);
    expect(bottomGap()).toBe(0);
  });

  it('keeps following when a fold shrank the content, a layout read clamped to it and a row landed before the scroll event', async () => {
    await rowsChange(1600);
    layout.top = 1100; // clamped to the folded content
    await rowsChange(1750);
    fireEvent.scroll(viewport);
    expect(following()).toBe(true);
    expect(bottomGap()).toBe(0);
  });

  it('keeps following when anchoring moved the position up for a shrink above, with growth below after it', async () => {
    await rowsChange(1940); // 60 px fold above the anchor
    layout.top = 1440; // the browser anchors
    await rowsChange(2040); // 100 px of new rows below
    fireEvent.scroll(viewport);
    expect(following()).toBe(true);
    expect(bottomGap()).toBe(0);
  });

  it('keeps following a send that queues: the composer clears, a layout read clamps, then the queued row lands', async () => {
    expect(layout.top).toBe(1500);
    // WKWebView, R-send-queued: the composer clears and the activity strip loses a line (the viewport grows by 102);
    // the field's autosize reads layout and the browser clamps. The queue snapshot then puts a row in the composer
    // (40 px back) before the frame, so the net change (+62) no longer explains the 102 px the position moved.
    await footerChanges(602);
    clamp();
    await footerChanges(562);
    fireEvent.scroll(viewport);
    expect(following()).toBe(true);
    expect(bottomGap()).toBe(0);
    layout.height += 30;
    resized();
    expect(bottomGap()).toBe(0);
  });

  it('samples a footer field that only changes its style height', async () => {
    await footerFieldResizes(602);
    clamp();
    await footerFieldResizes(562);
    fireEvent.scroll(viewport);
    expect(following()).toBe(true);
    expect(bottomGap()).toBe(0);
  });

  it('keeps a move that stops between the lowest sample and the bottom', async () => {
    // The lowest sample is 1398 (a viewport of 602); the move stops further down, at 1420, short of the bottom (1438).
    await footerChanges(602);
    await footerChanges(562);
    layout.top = 1420;
    fireEvent.scroll(viewport);
    expect(following()).toBe(true);
    expect(bottomGap()).toBe(0);
  });

  it('forgets the samples once it has acted: a later move up to the old sample is the reader', async () => {
    await footerChanges(602);
    clamp();
    await footerChanges(562);
    fireEvent.scroll(viewport);
    resized();
    // The owner is back at the bottom (1438) and has acted: the 1398 sample no longer explains anything.
    layout.top = 1420;
    fireEvent.scroll(viewport);
    expect(following()).toBe(false);
  });

  it('lets go when the reader scrolls up past every layout the footer changes made', async () => {
    await footerChanges(540);
    await footerChanges(500);
    layout.top = 1300;
    fireEvent.scroll(viewport);
    expect(following()).toBe(false);
  });

  it('lets go when the reader scrolls up further than a streamed chunk grew the content', () => {
    // A chunk adds 40 px before the frame; the reader's threaded scroll moved 100 px up and its wheel event comes after.
    // The move comes with growth, so the owner waits for the frame and does not write over the reader's scroll.
    layout.height += 40;
    layout.top = 1400;
    fireEvent.scroll(viewport);
    resized();
    expect(layout.top).toBe(1400);
    fireEvent.wheel(viewport, { deltaY: -40 });
    expect(following()).toBe(false);
    expect(layout.top).toBe(1400);
  });

  it('lets go for a selection drag up while a reply streams (no scroll input, a pointer held down)', () => {
    fireEvent.pointerDown(viewport.querySelector('p')!);
    for (let frame = 0; frame < 5; frame++) {
      layout.height += 30;
      layout.top -= 60;
      fireEvent.scroll(viewport);
      resized();
    }
    expect(following()).toBe(false);
    expect(layout.top).toBe(1200);
    fireEvent.pointerUp(window);
  });

  it('still lets go when something scrolls up with no layout behind it (Find, a jump)', () => {
    layout.top = 900;
    fireEvent.scroll(viewport);
    expect(following()).toBe(false);
    layout.height += 200;
    resized();
    expect(layout.top).toBe(900);
  });
});

describe('content shrinking below a reader who has scrolled up (#521)', () => {
  it('does not follow again when a fold clamps them to the bottom after they nudged down', () => {
    fireEvent.wheel(viewport, { deltaY: -100 });
    layout.top = 1200;
    fireEvent.scroll(viewport);
    fireEvent.wheel(viewport, { deltaY: 60 });
    layout.top = 1260;
    fireEvent.scroll(viewport);
    now += 200;
    // The turn ends and folds: the content below them goes, and the browser clamps them to the bottom.
    layout.height = 1600;
    clamp();
    fireEvent.scroll(viewport);
    expect(following()).toBe(false);
    layout.height += 300;
    resized();
    expect(layout.top).toBe(1100);
  });

  it('does not follow again when downward input is old', () => {
    fireEvent.wheel(viewport, { deltaY: -100 });
    layout.top = 1200;
    fireEvent.scroll(viewport);
    fireEvent.wheel(viewport, { deltaY: 40 });
    now += DOWN_INTENT_MS + 1;
    layout.top = 1500;
    fireEvent.scroll(viewport);
    expect(following()).toBe(false);
  });

  it('follows again when the reader’s own downward scroll reaches the bottom', () => {
    fireEvent.wheel(viewport, { deltaY: -100 });
    layout.top = 1200;
    fireEvent.scroll(viewport);
    fireEvent.wheel(viewport, { deltaY: 300 });
    now += 100;
    layout.top = 1500;
    fireEvent.scroll(viewport);
    expect(following()).toBe(true);
    layout.height += 100;
    resized();
    expect(bottomGap()).toBe(0);
  });
});
