import { AssistantRuntimeProvider, ThreadPrimitive, useExternalStoreRuntime } from '@assistant-ui/react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { RefCallback } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useUiPrefs } from '@/store/ui-prefs';
import { emitUserSent } from '../../controller/user-sent';
import { assistant, bash, text, user } from '../../messages/turn/__tests__/fixtures';
import { TranscriptScopeProvider } from '../../messages/turn/transcript-scope';
import { ChatThreadViewport } from '../ChatThreadViewport';
import { bottom, clamp, driveLayout, layout, resized, runFrame } from './scroll-owner-fixture';

vi.mock('../../messages/AssistantForkAction', () => ({ AssistantForkAction: () => null }));
vi.mock('@/features/side-chat/side-chat-scope', () => ({
  useSideAwareThreadId: () => 'thread',
  useSideChatScope: () => null,
}));
vi.mock('../ThreadFooter', () => ({
  ThreadFooter: ({ footerRef }: { footerRef: RefCallback<HTMLDivElement> }) => (
    <div ref={footerRef} data-testid="footer">
      <span />
    </div>
  ),
}));

driveLayout();
afterEach(() => {
  document.getSelection()?.removeAllRanges();
  useUiPrefs.setState(useUiPrefs.getInitialState());
});

const scrollers = ['plain', 'shadcn'] as const;
const prompt = user('Run the checks.');
const command = bash('cmd', 'pnpm test', { result: 'PASS\n'.repeat(50) });
interface ChatProps {
  scroller: (typeof scrollers)[number];
  done?: boolean;
  queued?: boolean;
}

function Chat({ scroller, done = false, queued }: ChatProps) {
  const runtime = useExternalStoreRuntime({
    messages: [
      prompt,
      assistant([command], 'tool', { running: !done }),
      assistant([text(done ? 'All passed.' : 'Checking results.')], 'answer', { running: !done }),
      ...(queued ? [user('One more check.', 'queued')] : []),
    ],
    isRunning: !done,
    onNew: async () => {},
  });
  const scope = { rootThreadId: scroller, chatId: 'chat', ancestors: [], pendingToolIds: new Set<string>() };
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <TooltipProvider>
        <TranscriptScopeProvider value={scope}>
          <ThreadPrimitive.Root>
            <ChatThreadViewport variant="main" />
          </ThreadPrimitive.Root>
        </TranscriptScopeProvider>
      </TooltipProvider>
    </AssistantRuntimeProvider>
  );
}

function open(scroller: (typeof scrollers)[number]) {
  useUiPrefs.setState({ transcriptScroller: scroller, showRunningSteps: true, finishedWork: 'fold' });
  vi.spyOn(HTMLElement.prototype, 'scrollTo').mockImplementation(function (
    this: HTMLElement,
    options?: ScrollToOptions | number,
  ) {
    if (typeof options === 'object') this.scrollTop = options.top ?? 0;
  });
  const view = render(<Chat scroller={scroller} />);
  const viewport = screen.getByTestId('chat-thread-viewport');
  return { view, viewport };
}

function settle(height: number, client = 620) {
  Object.assign(layout, { height, client });
  clamp();
  resized();
  runFrame();
  runFrame();
}

function openOutput(scroller: ChatProps['scroller']) {
  const { view, viewport } = open(scroller);
  const toggle = screen.getByTestId('chat-row-cmd-toggle');
  if (toggle.getAttribute('aria-expanded') === 'false') fireEvent.click(toggle);
  const output = screen.getByTestId('chat-bash-output');
  output.style.overflowY = 'auto';
  Object.defineProperties(output, {
    scrollHeight: { value: 930 },
    clientHeight: { value: 256 },
    scrollTop: { value: 674, writable: true },
  });
  act(() => emitUserSent(['thread']));
  settle(4896);
  return { view, viewport, output, toggle };
}

it.each(scrollers)('follows the same visible reply after scrolling command output (%s)', (scroller) => {
  const { view, viewport, output, toggle } = openOutput(scroller);
  const answer = viewport.querySelector('[data-message-id="answer"]');
  expect(answer).toBeInTheDocument();
  expect(layout.top).toBe(4276);
  fireEvent.wheel(output, { deltaY: -50 });
  output.scrollTop = 624;
  fireEvent.scroll(output);
  for (const height of [5006, 5072]) {
    settle(height);
    expect(bottom() - layout.top, 'streaming').toBeLessThanOrEqual(2);
    expect(answer).toBeInTheDocument();
  }
  fireEvent.click(toggle);
  settle(4800);
  view.rerender(<Chat scroller={scroller} done />);
  expect(screen.getByTestId(/^chat-work-toggle-/)).toHaveAttribute('aria-expanded', 'false');
  settle(4760);
  expect(bottom() - layout.top, 'completion').toBeLessThanOrEqual(2);
  settle(4860);
  expect(bottom() - layout.top, 'growth after fold').toBeLessThanOrEqual(2);
  settle(4860, 500);
  expect(bottom() - layout.top, 'footer').toBeLessThanOrEqual(2);
});

it.each(scrollers)('keeps PageUp and End local to focused command output (%s)', (scroller) => {
  const { viewport, output } = openOutput(scroller);
  act(() => output.focus());
  expect(output).toHaveFocus();
  fireEvent.keyDown(output, { key: 'PageUp' });
  output.scrollTop = 418;
  fireEvent.scroll(output);
  settle(5006);
  expect(layout.top).toBe(bottom());

  fireEvent.wheel(viewport, { deltaY: -120 });
  viewport.scrollTop = 4200;
  fireEvent.scroll(viewport);
  fireEvent.keyDown(output, { key: 'End' });
  settle(5072);
  expect(layout.top).toBe(4200);
});

function atOutputStart(scroller: ChatProps['scroller']) {
  const { viewport, output } = openOutput(scroller);
  fireEvent.scroll(viewport);
  output.scrollTop = 0;
  fireEvent.scroll(output);
  return { viewport, output };
}

const lateWheels = scrollers.flatMap((scroller) => [0, 68].map((growth) => ({ scroller, growth })));

it.each(lateWheels)('keeps following after a late wheel ($scroller, $growth px growth)', ({ scroller, growth }) => {
  const { viewport, output } = atOutputStart(scroller);
  fireEvent.wheel(output, { deltaY: -700 });
  layout.client += 40;
  clamp();
  layout.height += growth;
  fireEvent.scroll(viewport);
  settle(5006);
  expect(layout.top).toBe(bottom());

  fireEvent.scroll(viewport);
  fireEvent.wheel(output, { deltaY: -100 });
  viewport.scrollTop -= 100;
  fireEvent.scroll(viewport);
  settle(5072);
  expect(layout.top).toBe(4286);

  output.scrollTop = 674;
  viewport.scrollTop = bottom();
  fireEvent.scroll(viewport);
  fireEvent.wheel(output, { deltaY: 200 });
  settle(5128);
  expect(layout.top).toBe(bottom());
});

it.each(scrollers)('respects a late wheel that scrolls past the footer clamp (%s)', (scroller) => {
  const { viewport, output } = atOutputStart(scroller);
  layout.client += 40;
  clamp();
  viewport.scrollTop -= 100;
  layout.height += 68;
  fireEvent.scroll(viewport);
  fireEvent.wheel(output, { deltaY: -100 });
  settle(5006);
  expect(layout.top).toBe(4136);
});

const footerEvents = scrollers.flatMap((scroller) =>
  (['wheel first', 'scroll first'] as const).map((order) => ({ scroller, order })),
);

it.each(footerEvents)('respects scrolling up as the footer grows ($scroller, $order)', async ({ scroller, order }) => {
  const { viewport, output } = atOutputStart(scroller);
  settle(2000, 500);
  fireEvent.scroll(viewport);
  expect(viewport.scrollTop).toBe(1500);

  await act(async () => {
    screen.getByTestId('footer').append(document.createElement('div'));
    layout.client = 400;
  });
  const wheel = () => fireEvent.wheel(output, { deltaY: -60 });
  if (order === 'wheel first') wheel();
  viewport.scrollTop -= 60;
  fireEvent.scroll(viewport);
  if (order === 'scroll first') wheel();
  settle(2000, 400);
  expect(viewport.scrollTop).toBe(1440);
});

async function swapFooter(scroller: ChatProps['scroller']) {
  const { viewport, output } = atOutputStart(scroller);
  await act(async () => {
    screen.getByTestId('footer').replaceChildren(document.createElement('span'));
    layout.top -= 28;
  });
  return (order: (typeof footerEvents)[number]['order']) => {
    const wheel = () => fireEvent.wheel(output, { deltaY: -100 });
    if (order === 'wheel first') wheel();
    fireEvent.scroll(viewport);
    if (order === 'scroll first') wheel();
  };
}

it.each(footerEvents)('keeps following through a footer swap ($scroller, $order)', async ({ scroller, order }) => {
  const scroll = await swapFooter(scroller);
  scroll(order);
  settle(layout.height + 50);
  expect(bottom() - layout.top).toBeLessThanOrEqual(2);
});

it.each(footerEvents)('lets the reader scroll past a footer swap ($scroller, $order)', async ({ scroller, order }) => {
  const scroll = await swapFooter(scroller);
  const reading = layout.top - 100;
  layout.top = reading;
  layout.height += 68;
  scroll(order);
  settle(layout.height + 50);
  expect(layout.top).toBe(reading);
});

it.each(scrollers)('holds a selection until the reader sends (%s)', (scroller) => {
  const { viewport } = open(scroller);
  settle(2100);
  const top = layout.top;
  const selection = document.getSelection()!;
  selection.selectAllChildren(viewport.querySelector('[data-message-id="answer"]')!);
  fireEvent(document, new Event('selectionchange'));
  settle(2200);
  expect(layout.top).toBe(top);
  selection.removeAllRanges();
  act(() => emitUserSent(['thread']));
  settle(2300);
  expect(layout.top).toBe(bottom());
});

it.each(scrollers)('leaves a reader in history when a queued prompt arrives (%s)', async (scroller) => {
  const { view, viewport } = open(scroller);
  settle(2100);
  fireEvent.wheel(viewport, { deltaY: -120 });
  viewport.scrollTop = 400;
  fireEvent.scroll(viewport);
  view.rerender(<Chat scroller={scroller} done queued />);
  await act(async () => {});
  settle(2400);
  expect(screen.getByText('One more check.')).toBeInTheDocument();
  expect(layout.top).toBe(400);
});
