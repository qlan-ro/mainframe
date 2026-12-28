// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { beginBootRestore, decideBootRestore, isBootRestoring, resetBootRestore } from '../boot-restore';
import { chatControllerRegistry } from '../chat-controller-registry';

const FRAME = 16;
let loadState: Record<string, string>;
let views: object[];

beforeEach(() => {
  vi.useFakeTimers();
  resetBootRestore();
  loadState = {};
  views = [];
  vi.spyOn(chatControllerRegistry, 'get').mockImplementation(((id: string) =>
    loadState[id] ? { getState: () => ({ loadState: { type: loadState[id] } }) } : undefined) as never);
});
afterEach(() => {
  resetBootRestore();
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

/** Whether the app still holds `ms` later. */
const holdsAfter = (ms: number) => {
  vi.advanceTimersByTime(ms);
  return isBootRestoring();
};
/** Chat-1 is the one to reopen, and by default its history is in. */
const restore = (state = 'ready') => {
  beginBootRestore();
  loadState['chat-1'] = state;
  decideBootRestore('chat-1');
};

function add(parent: Element, attributes: Record<string, string>): HTMLElement {
  const el = document.createElement('div');
  for (const [name, value] of Object.entries(attributes)) el.setAttribute(name, value);
  parent.append(el);
  return el;
}

/** A transcript in the chat column, or in a workspace tab; jsdom has no layout, so `box` is set by hand. */
function transcript(chatId?: string, surface = 'chat') {
  const host = add(document.body, { 'data-surface': surface });
  const el = add(host, { 'data-mf-chat-thread': '', ...(chatId && { 'data-mf-chat-id': chatId }) });
  const box = { scrollHeight: 100, scrollTop: 0, clientHeight: 100 };
  for (const key of ['scrollHeight', 'scrollTop', 'clientHeight'] as const) {
    Object.defineProperty(el, key, { get: () => box[key] });
  }
  views.push(box);
  return { el, host, box };
}

/** The message list as both transcript lists render it: `loaded` messages, `drawn` of them as rows. */
function withList(loaded: number, drawn: number, attributes: Record<string, string> = {}) {
  const view = transcript('chat-1');
  const list = add(view.el, {
    'data-testid': 'chat-message-list',
    'data-loaded-count': String(loaded),
    ...attributes,
  });
  for (let i = 0; i < drawn; i++) add(list, { 'data-message-id': `m${i}` });
  const scroll = (scrollHeight: number, scrollTop: number) => Object.assign(view.box, { scrollHeight, scrollTop });
  return { ...view, list, scroll };
}

it('holds from the first healthy connection, once per page load, and only for a chat to reopen', () => {
  decideBootRestore('chat-1');
  expect(isBootRestoring()).toBe(false);
  beginBootRestore();
  expect(isBootRestoring()).toBe(true);
  decideBootRestore(null);
  expect(isBootRestoring()).toBe(false);
  beginBootRestore();
  expect(isBootRestoring()).toBe(false);
});

it.each(['ready', 'error'])('waits for the history of the last chat decided on (%s), with no chat column', (loaded) => {
  beginBootRestore();
  decideBootRestore('replaced');
  decideBootRestore('chat-1');
  loadState['replaced'] = 'ready';
  expect(holdsAfter(500)).toBe(true);
  loadState['chat-1'] = 'loading';
  expect(holdsAfter(200)).toBe(true);
  loadState['chat-1'] = loaded;
  expect(holdsAfter(FRAME)).toBe(true);
  expect(holdsAfter(100)).toBe(false);
});

it.each<[string, () => unknown, (() => void)?]>([
  ['the list never answers', () => undefined, beginBootRestore],
  ['a mounted chat never finishes loading', () => withList(1, 1), () => restore('loading')],
  ['the column never gets a transcript', () => add(document.body, { 'data-surface': 'chat' })],
  ['the transcript never gets a list', () => transcript('chat-1')],
  ['the default list never keeps its height', () => withList(40, 12, { 'data-virtualized': 'true' })],
])('shows what it has after 1.5 s when %s', (_when, arrange, begin = restore) => {
  arrange();
  begin();
  for (let elapsed = FRAME; elapsed < 1500; elapsed += FRAME) {
    // The default list corrects a row height every frame, at its tail each time.
    for (const view of views) Object.assign(view, { scrollHeight: 5000 + elapsed, scrollTop: 4900 + elapsed });
    expect(holdsAfter(FRAME)).toBe(true);
  }
  expect(holdsAfter(1500 % FRAME)).toBe(false);
});

it.each<[string, () => void]>([
  ['its rows sit at the tail', () => withList(40, 12).scroll(3000, 2900)],
  ['its rows end two px short of the tail', () => withList(1, 1).scroll(1000, 898)],
  ['its tail is a system message', () => add(withList(1, 0).list, { 'data-testid': 'chat-system-message' })],
  ['its tail is the reply’s placeholder', () => add(withList(1, 0).list, { 'data-testid': 'chat-reply-placeholder' })],
  [
    'its newest rows overflow the viewport, older ones still to mount',
    () => withList(40, 12, { 'data-rows-pending': '' }).scroll(2000, 1900),
  ],
  [
    'a chat kept behind it is away from its tail',
    () => {
      const kept = withList(40, 12);
      kept.scroll(3000, 0);
      add(kept.host, { 'data-kept-chat': 'hidden' }).append(kept.el);
      withList(1, 1);
    },
  ],
  [
    'a side chat in a tab is still loading, away from its tail',
    () => {
      add(transcript('side-1', 'tab').el, { 'data-testid': 'chat-thread-loading' });
      withList(1, 1);
    },
  ],
])('lifts at the decision itself when %s', (_when, arrange) => {
  arrange();
  restore();
  expect(isBootRestoring()).toBe(false);
});

it.each<[string, () => () => void]>([
  [
    'the rows are pinned to the tail',
    () => {
      const { scroll } = withList(40, 12);
      scroll(9000, 8897);
      return () => scroll(9000, 8900);
    },
  ],
  [
    'the default list reveals its measured rows',
    () => {
      const { list } = withList(1, 1);
      list.style.visibility = 'hidden';
      return () => (list.style.visibility = '');
    },
  ],
  [
    'a row is drawn for the loaded messages',
    () => {
      const { list } = withList(40, 0);
      return () => add(list, { 'data-message-id': 'm39' });
    },
  ],
  [
    'the newest rows overflow the viewport',
    () => {
      const { scroll } = withList(40, 6, { 'data-rows-pending': '' });
      return () => scroll(2000, 1900);
    },
  ],
  [
    'the column switches from another chat to this one',
    () => {
      const other = transcript('other');
      return () => {
        other.host.remove();
        withList(1, 1);
      };
    },
  ],
])('keeps holding until %s, and lifts on that frame', (_what, arrange) => {
  const settle = arrange();
  restore();
  expect(holdsAfter(400)).toBe(true);
  settle();
  expect(holdsAfter(FRAME)).toBe(false);
});

it.each([
  ['holds no messages', 0, {}],
  ['has every message folded away', 30, { 'data-rows-empty': '' }],
])('shows a chat that %s a beat after its transcript mounts, not after it is ready', (_what, loaded, attributes) => {
  // The boot prewarm can be ready long before the thread switch lands: the column still holds the draft.
  const draft = transcript();
  restore();
  expect(holdsAfter(300)).toBe(true);
  draft.host.remove();
  withList(loaded, 0, attributes);
  expect(holdsAfter(FRAME)).toBe(true);
  expect(holdsAfter(48)).toBe(false);
});

it('lifts over the default list only once its height has held for two frames', () => {
  const { scroll } = withList(40, 12, { 'data-virtualized': 'true' });
  scroll(7178, 7078);
  restore();
  expect(isBootRestoring()).toBe(true);
  expect(holdsAfter(FRAME)).toBe(true);
  // An estimated row height is replaced by the measured one, a frame after the reveal.
  scroll(7032, 6932);
  expect(holdsAfter(FRAME)).toBe(true);
  expect(holdsAfter(FRAME)).toBe(false);
});
