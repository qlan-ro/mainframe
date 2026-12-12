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
vi.mock('@/features/side-chat/side-chat-scope', () => ({ useSideAwareThreadId: () => 'thread' }));
vi.mock('../ThreadFooter', () => ({
  ThreadFooter: ({ footerRef }: { footerRef: RefCallback<HTMLDivElement> }) => <div ref={footerRef} />,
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

it.each(scrollers)('follows the same visible reply after a wheel scroll inside command output (%s)', (scroller) => {
  const { view, viewport } = open(scroller);
  fireEvent.click(screen.getByTestId('chat-row-cmd-toggle'));
  const output = screen.getByTestId('chat-bash-output');
  output.style.overflowY = 'auto';
  Object.defineProperties(output, {
    scrollHeight: { value: 930 },
    clientHeight: { value: 256 },
    scrollTop: { value: 674, writable: true },
  });
  act(() => emitUserSent(['thread']));
  settle(4896);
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
  view.rerender(<Chat scroller={scroller} done />);
  settle(5128);
  expect(bottom() - layout.top, 'completion').toBeLessThanOrEqual(2);
  settle(5128, 500);
  expect(bottom() - layout.top, 'footer').toBeLessThanOrEqual(2);
  settle(4800, 500);
  settle(4860, 500);
  expect(bottom() - layout.top, 'growth after fold').toBeLessThanOrEqual(2);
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
