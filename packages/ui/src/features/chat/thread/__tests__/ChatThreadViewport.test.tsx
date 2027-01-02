/**
 * Who scrolls the transcript, for each list of Settings › Chat: the real viewport, scroll owner or bottom pin, and
 * scroll-to-bottom button over a real external-store runtime. assistant-ui's own scroll controllers are off.
 */
import { OVERLAY_SELECTOR } from '@/lib/host/tauri/page-view/use-preview-occlusion';
import type { RefCallback } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import {
  AssistantRuntimeProvider,
  ComposerPrimitive,
  ThreadPrimitive,
  useExternalStoreRuntime,
} from '@assistant-ui/react';
import type { ThreadMessageLike } from '@assistant-ui/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  beginBootRestore,
  decideBootRestore,
  isBootRestoring,
  resetBootRestore,
} from '@/features/sessions/runtime/boot-restore';
import { chatControllerRegistry } from '@/features/sessions/runtime/chat-controller-registry';
import { useUiPrefs } from '@/store/ui-prefs';
import { ACTIVITY_JUMP_EVENT } from '@/features/session-panel/activity-source';
import { emitUserSent } from '../../controller/user-sent';
import { bottom, driveLayout, layout, resized, runFrame } from './scroll-owner-fixture';

// A drawn row, as the real transcript carries: the boot cover waits for one.
vi.mock('../../messages/turn/TurnTranscript', () => ({
  TurnTranscript: () => <button data-message-id="m1">Step</button>,
}));
vi.mock('../ThreadFooter', () => ({
  ThreadFooter: ({ footerRef }: { footerRef: RefCallback<HTMLDivElement> }) => (
    <div ref={footerRef} data-testid="footer" />
  ),
}));
const extras = vi.hoisted(() => ({
  state: { chatId: 'chat-1', loadState: { type: 'ready' }, runState: { type: 'idle', waiting: false } },
  trimToNewestPage: vi.fn(),
}));
vi.mock('../../runtime/chat-extras', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../runtime/chat-extras')>()),
  useChatExtras: () => ({ ...extras }),
}));
vi.mock('@/features/side-chat/side-chat-scope', () => ({
  useSideAwareThreadId: () => 'thread-1',
  useSideChatScope: () => null,
}));

import { ChatThreadViewport } from '../ChatThreadViewport';

driveLayout();

const MESSAGES: ThreadMessageLike[] = [{ id: 'm1', role: 'user', content: 'hello' }];
function Chat({ messages = MESSAGES, isRunning = false }: { messages?: ThreadMessageLike[]; isRunning?: boolean }) {
  const runtime = useExternalStoreRuntime<ThreadMessageLike>({
    messages,
    convertMessage: (message) => message,
    isRunning,
    onNew: async () => {},
  });
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <ThreadPrimitive.Root data-surface="chat">
        <ChatThreadViewport variant="main" />
        <ComposerPrimitive.Root>
          <ComposerPrimitive.Input autoFocus aria-label="Message" />
          <button type="button">Model</button>
        </ComposerPrimitive.Root>
      </ThreadPrimitive.Root>
    </AssistantRuntimeProvider>
  );
}

type Scroller = ReturnType<typeof useUiPrefs.getState>['transcriptScroller'];
function open(transcriptScroller: Scroller) {
  useUiPrefs.setState({ transcriptScroller });
  return render(<Chat />);
}
const viewport = () => screen.getByTestId('chat-thread-viewport');
/** A reader's scroll: wheel input, then the scroll it causes. */
const readerScrollsTo = (top: number) =>
  act(() => {
    fireEvent.wheel(viewport(), { deltaY: -100 });
    layout.top = top;
    fireEvent.scroll(viewport());
  });
let footerHeight = 120;

beforeEach(() => {
  footerHeight = 120;
  // assistant-ui scrolls through `scrollTo`: if one of its controllers ran, it would show in the position.
  HTMLElement.prototype.scrollTo = function (this: HTMLElement, options?: ScrollToOptions | number) {
    if (typeof options === 'object' && options.top !== undefined) this.scrollTop = options.top;
  } as HTMLElement['scrollTo'];
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return new DOMRect(0, 0, 0, this.dataset.testid === 'footer' ? footerHeight : 0);
  });
});
afterEach(() => useUiPrefs.setState({ transcriptScroller: useUiPrefs.getInitialState().transcriptScroller }));

it.each(['plain', 'shadcn', 'virtualized'] as const)(
  'offers the way down once the reader is more than 2 px above the bottom, over the footer (%s)',
  (scroller) => {
    open(scroller);
    const button = screen.getByTestId('chat-scroll-to-bottom');
    // A web page drawn above the DOM steps aside for it.
    expect(button.matches(OVERLAY_SELECTOR)).toBe(true);
    expect(button).toBeDisabled();
    expect(viewport()).not.toContainElement(button);
    expect(button.style.bottom).toBe('calc(120px + 0.5rem)');
    footerHeight = 200;
    resized();
    expect(button.style.bottom).toBe('calc(200px + 0.5rem)');

    readerScrollsTo(bottom() - 2);
    expect(button).toBeDisabled();
    readerScrollsTo(bottom() - 2.5);
    expect(button).toBeEnabled();
    fireEvent.click(button);
    expect(layout.top).toBe(bottom());
    expect(button).toBeDisabled();

    readerScrollsTo(300);
    act(() => emitUserSent(['thread-1']));
    expect(layout.top).toBe(bottom());
    expect(button).toBeDisabled();
  },
);

it.each(['plain', 'shadcn'] as const)('leaves a history jump in place before its scroll event (%s)', (scroller) => {
  open(scroller);
  fireEvent(window, new CustomEvent(ACTIVITY_JUMP_EVENT, { detail: { chatId: 'chat-1' } }));
  viewport().scrollTop = 400;
  layout.height += 100;
  resized();
  runFrame();
  expect(layout.top).toBe(400);
});

it('cuts the window when the turn ends, not while it waits on the user', async () => {
  vi.useFakeTimers();
  useUiPrefs.setState({ transcriptScroller: 'plain' });
  extras.trimToNewestPage.mockClear();
  extras.state.runState = { type: 'running', waiting: false };
  const view = render(<Chat isRunning />);
  const cuts = [
    { type: 'running', waiting: true },
    { type: 'running', waiting: false },
    { type: 'idle', waiting: false },
  ].map((runState) => {
    extras.state.runState = runState;
    view.rerender(<Chat isRunning={runState.type === 'running' && !runState.waiting} />);
    act(() => void vi.runOnlyPendingTimers());
    return extras.trimToNewestPage.mock.calls.length;
  });
  vi.useRealTimers();

  expect(cuts).toEqual([0, 0, 1]);
});

it('fades the virtualized list above its footer, which sticks inside the scroller', () => {
  open('virtualized');
  expect(viewport()).toContainElement(screen.getByTestId('footer'));
  expect(viewport().style.getPropertyValue('--scroll-fade-inset-b')).toBe('120px');
  footerHeight = 200;
  resized();
  expect(viewport().style.getPropertyValue('--scroll-fade-inset-b')).toBe('200px');
});

it('swaps the live viewport between the plain owner and shadcn, each with its footer below and its fades over it', () => {
  open('plain');
  const plain = viewport();
  for (const [name, value] of [
    ['data-transcript-scroller', 'plain'],
    ['data-mf-chat-thread', 'true'],
    ['data-mf-chat-id', 'chat-1'],
    ['data-scrollbar', 'none'],
  ])
    expect(plain).toHaveAttribute(name!, value);
  // Browser scroll anchoring stays on: the owner relies on it.
  expect(plain.className).not.toContain('overflow-anchor');
  expect(plain.className).toContain('overflow-y-auto');
  // Strips, not a mask: a mask on a scroller with every row mounted costs a streaming reply its frames.
  expect(plain.className).not.toContain('scroll-fade');
  expect(plain).not.toContainElement(screen.getByTestId('footer'));
  for (const edge of ['top', 'bottom'])
    expect(plain.parentElement).toContainElement(screen.getByTestId(`chat-thread-fade-${edge}`));

  act(() => useUiPrefs.getState().setTranscriptScroller('shadcn'));
  const shadcn = screen.getByRole('region', { name: 'Messages' });
  expect(shadcn).toHaveAttribute('data-transcript-scroller', 'shadcn');
  expect(shadcn).not.toContainElement(screen.getByTestId('footer'));
  expect(plain).not.toBeInTheDocument();
  act(() => useUiPrefs.getState().setTranscriptScroller('plain'));
  expect(shadcn).not.toBeInTheDocument();
  expect(viewport()).toHaveAttribute('data-transcript-scroller', 'plain');
});

it('re-pins shadcn after this thread sends while a downward wheel is parked at the bottom', () => {
  open('shadcn');
  layout.top = bottom();
  fireEvent.wheel(viewport(), { deltaY: 105 });
  emitUserSent(['other-thread']);
  runFrame();
  emitUserSent(['thread-1']);
  layout.height += 104;
  resized();
  runFrame();
  expect(layout.top).toBe(bottom());

  readerScrollsTo(300);
  emitUserSent(['other-thread']);
  runFrame();
  expect(layout.top).toBe(300);
});

it('leaves a reader who scrolled up in place when history arrives, a run starts or the daemon sends a held prompt', async () => {
  const view = open('virtualized');
  const settle = async () => {
    // assistant-ui delivers `thread.runStart` after the store update settles.
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    for (let frame = 0; frame < 5; frame++) runFrame();
  };
  readerScrollsTo(300);
  await settle();
  expect(layout.top, 'history arrived').toBe(300);
  view.rerender(<Chat isRunning />);
  await settle();
  expect(layout.top, 'a run started by itself').toBe(300);
  view.rerender(<Chat />);
  await settle();
  view.rerender(<Chat isRunning messages={[...MESSAGES, { id: 'q1', role: 'user', content: 'held' }]} />);
  await settle();
  expect(layout.top, 'the daemon sent a held prompt').toBe(300);
});

it('lifts the boot cover once the plain viewport shows its rows at the tail (#1006)', () => {
  const controller = { getState: () => ({ loadState: { type: 'ready' } }), subscribeState: () => () => undefined };
  vi.spyOn(chatControllerRegistry, 'get').mockImplementation((() => controller) as never);
  resetBootRestore();
  beginBootRestore();
  open('plain');
  // The owner pins before paint, so the drawn rows sit at the tail without any frame.
  expect(layout.top).toBe(bottom());
  layout.top = 300;
  decideBootRestore('chat-1');
  for (let frame = 0; frame < 10; frame++) runFrame();
  expect(isBootRestoring()).toBe(true);
  layout.top = bottom();
  runFrame();
  expect(isBootRestoring()).toBe(false);
  resetBootRestore();
});

it.each(['plain', 'shadcn', 'virtualized'] as const)(
  'leaves the keyboard in the messages when a turn starts by itself (%s)',
  async (transcriptScroller) => {
    useUiPrefs.setState({ transcriptScroller });
    const { rerender } = render(<Chat />);
    const startsATurn = async () => {
      rerender(<Chat isRunning />);
      await act(() => new Promise<void>((resolve) => setTimeout(resolve)));
      rerender(<Chat />);
    };
    act(() => screen.getByRole('button', { name: 'Model' }).focus());
    await startsATurn();
    expect(screen.getByRole('textbox', { name: 'Message' })).toHaveFocus();
    act(() => screen.getByRole('button', { name: 'Step' }).focus());
    await startsATurn();
    expect(screen.getByRole('button', { name: 'Step' })).toHaveFocus();
  },
);
