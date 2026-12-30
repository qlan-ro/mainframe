/**
 * The top of the transcript: loading an older page, and keeping the reader's place when it lands. The plain list's
 * owner does the second part itself (use-scroll-owner-prepend.test.tsx), so under it this component only shows state.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LOADING_MIN_VISIBLE_MS } from '@/lib/use-delayed-visible';
import { emitUserSent } from '../../controller/user-sent';
import { EarlierMessages, HISTORY_PREPEND_EVENT } from '../EarlierMessages';
import { TranscriptScrollProvider, type TranscriptScrollController } from '../transcript-scroll-context';

const chat = vi.hoisted(() => {
  const fresh = () => ({ id: 'chat', first: 'old', floor: 'old-item', hasMore: true, loading: false, error: '' });
  return { now: fresh(), reset: () => void (chat.now = fresh()), load: vi.fn() };
});
vi.mock('@assistant-ui/react', () => ({
  useAuiState: (select: (state: unknown) => unknown) => select({ thread: { messages: [{ id: chat.now.first }] } }),
}));
vi.mock('../../runtime/chat-extras', () => ({
  useChatExtras: () => {
    const { id, floor, hasMore, loading, error } = chat.now;
    return {
      state: { chatId: id, historyWindow: { hasMore, loading, error, floorItemId: floor } },
      loadEarlier: chat.load,
    };
  },
}));

/** A viewport 500 px high at 100 px, whose reader sees the message 20 px below its top. */
const layout = { height: 2000, top: 100, message: 120 };
let viewport: HTMLDivElement;
let message: HTMLElement;
let frames: FrameRequestCallback[];
let resize: () => void;
const boundary = () => screen.getByTestId('chat-history-boundary');

beforeEach(() => {
  chat.reset();
  chat.load.mockReset().mockResolvedValue(true);
  Object.assign(layout, { height: 2000, top: 100, message: 120 });
  viewport = document.createElement('div');
  viewport.innerHTML = '<div data-message-id="old">Reading anchor</div>';
  message = viewport.firstElementChild as HTMLElement;
  message.getBoundingClientRect = () => new DOMRect(0, layout.message - layout.top, 0, 40);
  Object.defineProperties(viewport, {
    clientHeight: { value: 500 },
    scrollHeight: { get: () => layout.height },
    scrollTop: { get: () => layout.top, set: (top: number) => (layout.top = top) },
  });
  document.body.append(viewport);
  frames = [];
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback));
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal(
    'ResizeObserver',
    class {
      private active = true;
      constructor(callback: () => void) {
        resize = () => this.active && callback();
      }
      observe() {}
      disconnect() {
        this.active = false;
      }
    },
  );
});
afterEach(() => {
  viewport.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function show(scroll: Partial<TranscriptScrollController> = {}) {
  const release = vi.fn();
  const value = {
    viewportElement: { current: viewport },
    isFollowing: () => false,
    beginInteraction: vi.fn(() => release),
    ...scroll,
  };
  const ui = () => (
    <TranscriptScrollProvider value={value}>
      <EarlierMessages />
    </TranscriptScrollProvider>
  );
  const view = render(ui());
  const update = (next: Partial<typeof chat.now>) => (Object.assign(chat.now, next), view.rerender(ui()));
  return {
    release,
    beginInteraction: value.beginInteraction,
    update,
    /** 300 px of older history lands above, as a new first message or as more items of the same one. */
    prepend: (first = 'earlier') => {
      act(() => void window.dispatchEvent(new CustomEvent(HISTORY_PREPEND_EVENT, { detail: 'chat' })));
      layout.height += 300;
      layout.message += 300;
      update({ first, floor: 'earlier-item' });
    },
  };
}
const virtualList = () => {
  const list = viewport.appendChild(document.createElement('div'));
  Object.assign(list.dataset, { testid: 'chat-message-list', virtualized: 'true' });
  return list;
};

describe('the place of a reader when an older page lands', () => {
  it.each<[string, boolean, number, () => string | void]>([
    ['the message being read where it was', false, 400, () => {}],
    [
      'the item being read where it was, when the page extends its message',
      false,
      400,
      () => {
        message.getBoundingClientRect = () => new DOMRect(0, -200, 0, 1100);
        const item = message.appendChild(document.createElement('div'));
        item.dataset.historyItemId = 'held-tool';
        item.getBoundingClientRect = () => new DOMRect(0, layout.message - layout.top, 0, 40);
        return 'old';
      },
    ],
    ['a pinned reader at the bottom', true, 2300, () => {}],
  ])('keeps %s', (_, pinned, top, setUp) => {
    const first = setUp();
    const view = show({ isFollowing: () => pinned });
    view.prepend(first ?? undefined);
    expect(layout.top).toBe(top);
    expect(view.release).toHaveBeenCalledTimes(1);
    expect(boundary()).toHaveAttribute('aria-busy', 'false');
  });

  it.each([false, true])('lets go once the virtual list settles, though its tail still grows (pinned=%s)', (pinned) => {
    virtualList();
    const view = show({ isFollowing: () => pinned });
    view.prepend();
    for (let frame = 0; frame < 10; frame++)
      act(() => {
        layout.height += 20;
        resize();
        frames.shift()?.(frame * 16);
      });
    expect(view.release).toHaveBeenCalledTimes(1);
    expect(boundary()).toHaveAttribute('aria-busy', 'false');
  });

  it.each<[string, number, () => void]>([
    ['a wheel of 1 px', 399, () => fireEvent.wheel(viewport, { deltaY: -1 })],
    ['a touch', 380, () => fireEvent.touchMove(viewport)],
    [
      'a scroll key another listener took',
      380,
      () => {
        const event = new KeyboardEvent('keydown', { key: 'Home', cancelable: true });
        event.preventDefault();
        viewport.dispatchEvent(event);
      },
    ],
    ['the user’s own send', 1800, () => act(() => emitUserSent(['chat']))],
  ])('stops restoring at %s while the page settles', async (_, top, input) => {
    const list = virtualList();
    const view = show();
    view.prepend();
    expect(layout.top).toBe(400);
    expect(boundary()).toHaveAttribute('aria-busy', 'true');
    input();
    layout.top = top;
    // The list keeps mutating as it measures.
    await act(async () => void list.append(document.createElement('div')));
    act(() => frames.splice(0).forEach((frame) => frame(16)));
    expect(layout.top).toBe(top);
    expect(view.release).toHaveBeenCalledTimes(1);
  });

  it('is left to the plain list’s owner: no write, no lock', () => {
    const view = show({ owned: true });
    view.prepend();
    expect(layout.top).toBe(100);
    expect(view.beginInteraction).not.toHaveBeenCalled();
  });
});

it('loads a page once per upward gesture near the top, not while a landed page waits for its position', () => {
  let landing = true;
  show({ landing: () => landing });
  fireEvent.pointerDown(message);
  fireEvent.scroll(viewport);
  fireEvent.wheel(viewport, { deltaY: -100 });
  expect(chat.load).not.toHaveBeenCalled();
  landing = false;
  fireEvent.scroll(viewport);
  fireEvent.scroll(viewport);
  expect(chat.load).toHaveBeenCalledTimes(1);
});

it('loads earlier only when input leaves nested output and scrolls the transcript up', () => {
  show({ owned: true });
  message.style.overflowY = 'auto';
  Object.defineProperties(message, { scrollHeight: { value: 800 }, clientHeight: { value: 200 } });
  message.scrollTop = 100;
  fireEvent.keyDown(message, { key: 'PageUp' });
  fireEvent.touchStart(message, { touches: [{ clientY: 20 }] });
  fireEvent.touchMove(message, { touches: [{ clientY: 80 }] });
  message.scrollTop = 0;
  fireEvent.scroll(message);
  fireEvent.wheel(message, { deltaY: -100 });
  expect(chat.load).not.toHaveBeenCalled();
  layout.top = 50;
  fireEvent.scroll(viewport);
  expect(chat.load).toHaveBeenCalledTimes(1);
});

describe('the row above the first message', () => {
  const pending = { get: () => true, subscribe: () => () => undefined, set: () => undefined };
  it.each<[string, Partial<typeof chat.now>, Partial<TranscriptScrollController>, string]>([
    ['more', {}, {}, 'Earlier messages'],
    ['loading', { loading: true }, {}, 'Loading earlier messages…'],
    ['error', { error: 'Could not load' }, {}, 'Couldn’t load the earlier messages · Could not loadRetry'],
    ['start', { hasMore: false }, {}, 'Beginning of conversation'],
    ['pending', { hasMore: false }, { tailPending: pending }, ''],
  ])('says what is above the plain list (%s), with no alert in the live region', (...row) => {
    const [state, now, scroll, text] = row;
    Object.assign(chat.now, now);
    show({ owned: true, ...scroll });
    expect(boundary()).toHaveAttribute('data-state', state);
    expect(boundary()).toHaveTextContent(new RegExp(`^${text}$`));
    expect(boundary()).toHaveClass(state === 'start' || state === 'pending' ? 'h-0' : 'h-12');
    expect(boundary().matches('[aria-live]')).toBe(state !== 'error');
    expect(screen.queryAllByRole('alert')).toHaveLength(state === 'error' ? 1 : 0);
    const spinner = screen.queryByTestId('chat-history-spinner');
    expect(spinner?.querySelector('svg')?.getAttribute('aria-hidden')).toBe(state === 'loading' ? 'true' : undefined);
  });

  it('says the beginning only to screen readers, and moves nothing when paging reaches it', () => {
    const { update } = show({ owned: true });
    expect(boundary()).toHaveClass('h-12');
    update({ hasMore: false });
    expect(screen.getByText('Beginning of conversation')).toHaveClass('sr-only');
    expect(boundary()).toHaveClass('h-12');
  });

  it('holds the spinner for a minimum time, but not into another chat', () => {
    vi.useFakeTimers();
    chat.now.loading = true;
    const { update } = show({ owned: true });
    expect(boundary()).toHaveAttribute('aria-busy', 'true');
    act(() => void vi.advanceTimersByTime(100));
    update({ loading: false });
    expect(boundary()).toHaveAttribute('aria-busy', 'false');
    act(() => void vi.advanceTimersByTime(LOADING_MIN_VISIBLE_MS - 101));
    expect(boundary()).toHaveAttribute('data-state', 'loading');
    act(() => void vi.advanceTimersByTime(2));
    expect(boundary()).toHaveAttribute('data-state', 'more');
    update({ loading: true });
    update({ loading: false, id: 'other' });
    expect(boundary()).toHaveAttribute('data-state', 'more');
  });

  it.each([
    ['chat-load-earlier', ''],
    ['chat-load-earlier-retry', 'Could not load'],
  ])('loads from its %s button, and keeps focus when that button goes away', (button, error) => {
    chat.now.error = error;
    const { update } = show({ owned: true });
    screen.getByTestId(button).focus();
    fireEvent.click(screen.getByTestId(button));
    expect(chat.load).toHaveBeenCalledTimes(1);
    update({ loading: true });
    expect(boundary()).toHaveFocus();
  });

  it('is plain text with a button over the virtualized list', () => {
    const { update } = show();
    fireEvent.click(screen.getByTestId('chat-load-earlier'));
    expect(chat.load).toHaveBeenCalledTimes(1);
    update({ loading: true });
    expect(boundary()).toHaveTextContent('Loading earlier messages…');
    expect(boundary()).not.toHaveAttribute('data-state');
    expect(screen.queryByTestId('chat-history-spinner')).toBeNull();
    update({ loading: false, hasMore: false });
    expect(boundary()).toHaveTextContent('Beginning of conversation');
  });
});
