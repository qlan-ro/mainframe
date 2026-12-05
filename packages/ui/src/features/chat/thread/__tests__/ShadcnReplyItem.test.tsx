// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ThreadMessageLike } from '@assistant-ui/react';
import { MessageScroller } from '@shadcn/react/message-scroller';
import { components, controller, Harness, make } from './plain-messages-fixture';
import { RecordingResizeObserver } from './pin-viewport-fixture';
import { PlainMessages } from '../PlainMessages';
import { TranscriptScrollProvider } from '../transcript-scroll-context';

function shadcnTree(shown: ThreadMessageLike[], isRunning = false) {
  return (
    <Harness messages={shown} isRunning={isRunning}>
      <MessageScroller.Provider autoScroll>
        <MessageScroller.Root>
          <MessageScroller.Viewport>
            <TranscriptScrollProvider value={{ ...controller, shadcn: true }}>
              <PlainMessages components={components} />
            </TranscriptScrollProvider>
          </MessageScroller.Viewport>
        </MessageScroller.Root>
      </MessageScroller.Provider>
    </Harness>
  );
}

describe('shadcn transcript items', () => {
  it('keeps the existing shadcn item elements and their turn anchors when history lands above them', () => {
    const messages = make(12);
    const view = render(shadcnTree(messages.slice(4)));
    const list = screen.getByTestId('chat-message-list');
    const original = list.querySelector(':scope > [data-message-id="m4"]');
    expect(original).toHaveAttribute('data-scroll-anchor', 'true');
    view.rerender(shadcnTree(messages));
    expect(list.firstElementChild).toHaveAttribute('data-message-id', 'm0');
    expect(list.querySelector(':scope > [data-message-id="m4"]')).toBe(original);
    expect(list.querySelector(':scope > [data-message-id="m5"]')).toHaveAttribute('data-scroll-anchor', 'false');
  });

  it('holds the previous list height through a row swap and releases it after a real shrink', () => {
    RecordingResizeObserver.instances = [];
    vi.stubGlobal('ResizeObserver', RecordingResizeObserver);
    try {
      const view = render(shadcnTree(make(4), true));
      const list = screen.getByTestId('chat-message-list');
      const wrapper = list.parentElement!;
      const resize = (blockSize: number) => {
        for (const observer of RecordingResizeObserver.instances) {
          if (observer.observe.mock.calls.some(([target]) => target === list)) {
            const size = [{ blockSize, inlineSize: 800 }];
            const entry = {
              target: list,
              borderBoxSize: size,
              contentBoxSize: size,
              devicePixelContentBoxSize: size,
              contentRect: new DOMRect(0, 0, 800, blockSize),
            };
            observer.callback([entry], observer);
          }
        }
      };
      resize(3981);
      expect(wrapper.style.minHeight).toBe('3981px');
      resize(3955);
      expect(wrapper.style.minHeight).toBe('3955px');
      view.unmount();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('keeps the shadcn viewport at the tail when the stand-in becomes a live reply', async () => {
    const sent = make(3);
    const view = render(shadcnTree(sent, true));
    const list = screen.getByTestId('chat-message-list');
    const viewport = screen.getByRole('region', { name: 'Messages' });
    Object.defineProperties(viewport, {
      clientHeight: { value: 987 },
      scrollHeight: { value: 4250 },
      scrollTo: {
        value: ({ top }: ScrollToOptions) => {
          viewport.scrollTop = top ?? 0;
        },
      },
    });
    viewport.scrollTop = 3263;
    const prompt = list.querySelector(':scope > [data-message-id="m2"]')!;
    const pending = screen.getAllByTestId('row')[3]!.closest('[data-scroll-anchor]');
    const oldPrompt = list.querySelector(':scope > [data-message-id="m0"]')!;
    vi.spyOn(oldPrompt, 'getBoundingClientRect').mockImplementation(
      () => new DOMRect(0, -viewport.scrollTop, 800, 100),
    );
    const mutations = new MutationObserver(() => {});
    mutations.observe(list, { childList: true });
    try {
      view.rerender(shadcnTree(make(4), true));
      const structuralChanges = mutations.takeRecords().length;
      await Promise.resolve();
      expect(viewport.scrollTop).toBe(3263);
      expect(list.querySelector(':scope > [data-message-id="m3"]')).toBe(pending);
      await waitFor(() => expect(pending).toHaveTextContent('text 3'));
      expect(prompt).toHaveAttribute('data-scroll-anchor', 'true');
      expect(structuralChanges).toBe(0);
    } finally {
      mutations.disconnect();
    }
  });
});
