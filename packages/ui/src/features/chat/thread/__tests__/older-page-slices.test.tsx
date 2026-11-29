// @vitest-environment jsdom
import { act, render, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ACTIVITY_JUMP_EVENT } from '@/features/session-panel/activity-source';
import { useFindInChatStore } from '../../find/find-in-chat-store';
import { useTailFirstRows } from '../use-tail-first-rows';
import { useScrollOwner } from '../use-scroll-owner';
import { HISTORY_PREPEND_EVENT } from '../history-prepend-event';
import type { TranscriptScrollController } from '../transcript-scroll-context';

const make = (count: number, from = 0) => Array.from({ length: count }, (_, i) => ({ id: `m${from + i}` }));
/** A row's place in the full list: `m12` is 12th. */
const order = (id: string) => Number(id.slice(1));
const owner = (
  beforePrepend: () => void,
  extra: Partial<TranscriptScrollController> = {},
): TranscriptScrollController => ({
  owned: true,
  chatId: 'chat',
  findOwner: true,
  viewportElement: { current: null },
  isFollowing: () => false,
  beginInteraction: () => () => undefined,
  beforePrepend,
  ...extra,
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) =>
    setTimeout(() => callback(performance.now()), 16),
  );
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  useFindInChatStore.setState({ isOpen: false });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const tick = () => act(() => void vi.advanceTimersByTime(17));

describe('older page slices', () => {
  it('lands a page nearest the reader first and captures the anchor before each slice', () => {
    let rows = make(6, 30);
    const captured: string[] = [];
    let landing = 0;
    const scroll = owner(() => captured.push(result.current[0]!.id), {
      getPrependVersion: () => landing,
    });
    const { result, rerender } = renderHook(() => useTailFirstRows(rows, scroll, order));
    landing++;
    rows = [...make(30), ...rows];
    rerender();
    expect(result.current[0]!.id).toBe('m28');
    tick();
    expect(captured).toEqual(['m28']);
    expect(result.current[0]!.id).toBe('m26');
    for (let i = 0; i < 14; i++) tick();
    expect(result.current).toEqual(rows);
  });

  it.each(['find', 'jump'])('flushes an unfinished page for %s', (action) => {
    let rows = make(6, 30);
    let landing = 0;
    const scroll = owner(vi.fn(), { getPrependVersion: () => landing });
    const { result, rerender } = renderHook(() => useTailFirstRows(rows, scroll, order));
    landing++;
    rows = [...make(30), ...rows];
    rerender();
    expect(result.current).toHaveLength(8);
    act(() => {
      if (action === 'find') useFindInChatStore.setState({ isOpen: true });
      else window.dispatchEvent(new CustomEvent(ACTIVITY_JUMP_EVENT, { detail: { chatId: 'chat' } }));
    });
    expect(result.current).toEqual(rows);
    tick();
    expect(result.current).toEqual(rows);
  });

  it('preserves the reader offset when a page lands during a wheel burst', () => {
    let resize: () => void = () => undefined;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          resize = callback;
        }
        observe() {}
        disconnect() {}
      },
    );
    function Transcript({ rows }: { rows: ReturnType<typeof make> }) {
      const owner = useScrollOwner('thread', 'chat', { openAt: 'top' });
      const shown = useTailFirstRows(rows, owner.controller, order);
      return (
        <div ref={owner.setViewport} data-testid="viewport">
          <div ref={owner.setContent} data-testid="content">
            {shown.map(({ id }) => (
              <p key={id}>{id}</p>
            ))}
          </div>
        </div>
      );
    }
    const view = render(<Transcript rows={make(6, 30)} />);
    const viewport = view.getByTestId('viewport');
    const content = view.getByTestId('content');
    const row = view.getByText('m30');
    const rect = (top: number) => ({ top, height: 50, width: 100, left: 0 }) as DOMRect;
    const elementFromPoint = document.elementFromPoint;
    document.elementFromPoint = () => row;
    try {
      Object.defineProperties(viewport, {
        clientHeight: { value: 300 },
        scrollHeight: { get: () => content.children.length * 50 },
      });
      viewport.getBoundingClientRect = () => rect(0);
      content.getBoundingClientRect = () => rect(-viewport.scrollTop);
      row.getBoundingClientRect = () => rect(Array.from(content.children).indexOf(row) * 50 - viewport.scrollTop);
      Object.defineProperty(viewport, 'scrollBy', {
        value: ({ top = 0 }: ScrollToOptions) => {
          viewport.scrollTop += top;
        },
      });
      const wheel = () => viewport.dispatchEvent(new WheelEvent('wheel', { deltaY: -60 }));
      act(() => {
        wheel();
        vi.advanceTimersByTime(10);
        wheel();
        window.dispatchEvent(new CustomEvent(HISTORY_PREPEND_EVENT, { detail: 'chat' }));
      });
      view.rerender(<Transcript rows={make(12, 24)} />);
      tick();
      expect(content.children).toHaveLength(6);
      expect(row.getBoundingClientRect().top).toBe(0);
      act(() => vi.advanceTimersByTime(79));
      for (let count = 8; count <= 12; count += 2) {
        expect(content.children).toHaveLength(count);
        act(() => resize());
        expect(row.getBoundingClientRect().top).toBe(0);
        tick();
      }
    } finally {
      view.unmount();
      document.elementFromPoint = elementFromPoint;
    }
  });
});
