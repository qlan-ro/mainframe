/** The plain transcript list, and the shadcn scroller's items over the same rows, on a real external-store runtime. */
import { act, render, screen, waitFor } from '@testing-library/react';
import {
  AssistantRuntimeProvider,
  MessagePrimitive,
  ThreadPrimitive,
  useExternalStoreRuntime,
  type ThreadMessageLike,
} from '@assistant-ui/react';
import { MessageScroller } from '@shadcn/react/message-scroller';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TranscriptScrollProvider } from '../transcript-scroll-context';
import { FIRST_ROWS } from '../use-tail-first-rows';
import { RecordingResizeObserver } from './pin-viewport-fixture';

/** The messages a folded turn draws nothing for. */
const folded = vi.hoisted(() => ({ ids: new Set<string>() }));
vi.mock('../use-folded-away-rows', () => ({ useFoldedAwayRows: () => folded.ids }));
vi.mock('../TimeMarker', () => ({ TimeMarker: ({ index }: { index: number }) => <i data-time-marker={index} /> }));
vi.mock('../VirtualMessages', () => ({ VirtualMessages: () => <div data-testid="virtual-list" /> }));
vi.mock('@/lib/after-first-paint', () => ({ markFirstTranscriptShown: vi.fn() }));

import { markFirstTranscriptShown } from '@/lib/after-first-paint';
import { TranscriptList } from '../TranscriptList';

const Row = () => (
  <MessagePrimitive.Root data-testid="row">
    <MessagePrimitive.Parts />
  </MessagePrimitive.Root>
);
const components = { UserMessage: Row, AssistantMessage: Row, SystemMessage: Row };
const user = (id: string, content: string): ThreadMessageLike => ({ id, role: 'user', content });
/** `count` messages, the user's and the assistant's in turn. */
const make = (count: number) =>
  Array.from({ length: count }, (_, i): ThreadMessageLike => {
    return { ...user(`m${i}`, `text ${i}`), role: i % 2 === 0 ? 'user' : 'assistant' };
  });

type Scroller = 'plain' | 'virtualized' | 'shadcn';
function Transcript(props: { messages: ThreadMessageLike[]; isRunning?: boolean; scroller?: Scroller }) {
  const { messages, isRunning = false, scroller = 'plain' } = props;
  const runtime = useExternalStoreRuntime<ThreadMessageLike>({
    messages,
    convertMessage: (message) => message,
    isRunning,
    onNew: async () => {},
  });
  const shadcn = scroller === 'shadcn';
  const controller = {
    owned: scroller !== 'virtualized',
    shadcn,
    viewportElement: { current: null },
    isFollowing: () => true,
    beginInteraction: () => () => undefined,
  };
  const list = (
    <TranscriptScrollProvider value={controller}>
      <TranscriptList components={components} />
    </TranscriptScrollProvider>
  );
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <ThreadPrimitive.Root>
        {shadcn ? (
          <MessageScroller.Provider autoScroll={false}>
            <MessageScroller.Root>
              <MessageScroller.Viewport preserveScrollOnPrepend={false}>{list}</MessageScroller.Viewport>
            </MessageScroller.Root>
          </MessageScroller.Provider>
        ) : (
          list
        )}
      </ThreadPrimitive.Root>
    </AssistantRuntimeProvider>
  );
}

beforeEach(() => {
  folded.ids = new Set();
  vi.mocked(markFirstTranscriptShown).mockClear();
});
afterEach(() => vi.unstubAllGlobals());

const list = () => screen.getByTestId('chat-message-list');
const rows = () => screen.queryAllByTestId('row');
const texts = () => rows().map((row) => row.textContent);

it('draws a short window whole, in order, each row with its index from the list', () => {
  render(<Transcript messages={make(4)} />);
  expect(texts()).toEqual(['text 0', 'text 1', 'text 2', 'text 3']);
  const markers = [...list().querySelectorAll('[data-time-marker]')].map((node) =>
    node.getAttribute('data-time-marker'),
  );
  expect(markers).toEqual(['0', '1', '2', '3']);
  expect(list()).toHaveAttribute('data-loaded-count', '4');
  expect(list()).toHaveAttribute('data-loaded-user-count', '2');
  expect(list()).toHaveAttribute('data-virtualized', 'false');
  expect(markFirstTranscriptShown).toHaveBeenCalledTimes(1);
});

it('mounts the newest rows of a long window first, and marks the rest as pending until all are in', async () => {
  render(<Transcript messages={make(40)} />);
  expect(rows()).toHaveLength(FIRST_ROWS);
  expect(texts()[FIRST_ROWS - 1]).toBe('text 39');
  expect(list()).toHaveAttribute('data-loaded-count', '40');
  // The boot cover reads the mark.
  expect(list()).toHaveAttribute('data-rows-pending', '');
  await waitFor(() => expect(rows()).toHaveLength(40));
  expect(list()).not.toHaveAttribute('data-rows-pending');
  expect(list()).not.toHaveAttribute('data-rows-empty');
});

it.each([
  ['between drawn ones', ['m1', 'm2'], ['text 0', 'text 3']],
  ['at the end', ['m2', 'm3'], ['text 0', 'text 1']],
  ['that is every one (the boot cover reads an empty chat)', ['m0', 'm1', 'm2', 'm3'], []],
])('leaves out a folded turn’s messages that draw nothing, %s, but counts them', (_, ids, expected) => {
  folded.ids = new Set(ids);
  render(<Transcript messages={make(4)} />);
  expect(texts()).toEqual(expected);
  expect(list()).toHaveAttribute('data-loaded-count', '4');
  expect(list().hasAttribute('data-rows-empty')).toBe(expected.length === 0);
});

it('keeps the rows of a sent message and of the coming reply when the message is confirmed', () => {
  const sent = (id: string) => [...make(2), user(id, 'sent')];
  const view = render(<Transcript messages={sent('local:c1')} isRunning />);
  const [, , bubble, standIn] = rows();
  const standInId = standIn!.dataset.messageId;
  expect(bubble).toHaveTextContent('sent');
  view.rerender(<Transcript messages={sent('confirmed-1')} isRunning />);
  expect(rows()).toHaveLength(4);
  expect(rows()[2]).toBe(bubble);
  expect(rows()[3]).toBe(standIn);
  expect(rows()[3]!.dataset.messageId).not.toBe(standInId);
  expect(screen.queryByTestId('chat-turn-status'), 'the legacy list’s status row').toBeNull();
  const reply: ThreadMessageLike = { id: 'a9', role: 'assistant', content: 'reply' };
  view.rerender(<Transcript messages={[...sent('confirmed-1'), reply]} />);
  expect(rows()[2]).toBe(bubble);
  expect(texts()).toEqual(['text 0', 'text 1', 'sent', 'reply']);
});

it('is the virtualized list without the scroll owner', () => {
  render(<Transcript messages={make(2)} scroller="virtualized" />);
  expect(screen.getByTestId('virtual-list')).toBeInTheDocument();
  expect(screen.queryByTestId('chat-message-list')).toBeNull();
});

const item = (id: string) => list().querySelector(`:scope > [data-message-id="${id}"]`);

it('keeps shadcn items in place without anchoring to a prompt when history lands above them', () => {
  const view = render(<Transcript messages={make(12).slice(4)} scroller="shadcn" />);
  const original = item('m4');
  expect(original).toHaveAttribute('data-scroll-anchor', 'false');
  expect(item('m5')).toHaveAttribute('data-scroll-anchor', 'false');
  view.rerender(<Transcript messages={make(12)} scroller="shadcn" />);
  expect(list().firstElementChild).toHaveAttribute('data-message-id', 'm0');
  expect(item('m4')).toBe(original);
});

it('holds the shadcn list’s last measured height, so a row swap cannot clamp the position', () => {
  RecordingResizeObserver.instances = [];
  vi.stubGlobal('ResizeObserver', RecordingResizeObserver);
  render(<Transcript messages={make(4)} isRunning scroller="shadcn" />);
  const watching = RecordingResizeObserver.instances.filter(({ observe }) =>
    observe.mock.calls.some(([target]) => target === list()),
  );
  for (const blockSize of [3981, 3955]) {
    const size = [{ blockSize, inlineSize: 800 }];
    const contentRect = new DOMRect(0, 0, 800, blockSize);
    const entry = { target: list(), borderBoxSize: size, contentBoxSize: size, devicePixelContentBoxSize: size };
    act(() => watching.forEach((observer) => observer.callback([{ ...entry, contentRect }], observer)));
    expect(list().parentElement!.style.minHeight).toBe(`${blockSize}px`);
  }
});

it('turns the shadcn stand-in into the live reply in place, with the viewport at the tail', async () => {
  const view = render(<Transcript messages={make(3)} isRunning scroller="shadcn" />);
  const viewport = screen.getByRole('region', { name: 'Messages' });
  Object.defineProperties(viewport, { clientHeight: { value: 987 }, scrollHeight: { value: 4250 } });
  viewport.scrollTo = ((to: ScrollToOptions) => void (viewport.scrollTop = to.top ?? 0)) as typeof viewport.scrollTo;
  viewport.scrollTop = 3263;
  const pending = rows()[3]!.closest('[data-scroll-anchor]');
  vi.spyOn(item('m0')!, 'getBoundingClientRect').mockImplementation(
    () => new DOMRect(0, -viewport.scrollTop, 800, 100),
  );
  const mutations = new MutationObserver(() => {});
  mutations.observe(list(), { childList: true });
  view.rerender(<Transcript messages={make(4)} isRunning scroller="shadcn" />);
  expect(mutations.takeRecords()).toEqual([]);
  mutations.disconnect();
  await waitFor(() => expect(pending).toHaveTextContent('text 3'));
  expect(viewport.scrollTop).toBe(3263);
  expect(item('m3')).toBe(pending);
  expect(item('m2')).toHaveAttribute('data-scroll-anchor', 'false');
});
