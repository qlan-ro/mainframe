import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useComposerSegments } from '../segment-store';
import { useCanSubmit, useSubmitComposition } from '../use-submit-composition';

const THREAD_ID = 'thread-1';
const appendSpy = vi.fn();
const resetSpy = vi.fn();
let liveText = '';
let liveAttachments: unknown[] = [];
let liveCanSend = false;

const getState = () => ({
  text: liveText,
  attachments: liveAttachments,
  canSend: liveCanSend,
  runConfig: { custom: { effort: 'high' } },
});

vi.mock('@assistant-ui/react', () => ({
  useAui: () => ({
    thread: { append: appendSpy },
    composer: { __internal_getRuntime: () => ({ getState }), getState, reset: resetSpy },
  }),
  useAuiState: (select: (state: Record<string, unknown>) => unknown) =>
    select({ threadListItem: { id: THREAD_ID }, composer: getState() }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  liveText = '';
  liveAttachments = [];
  liveCanSend = false;
  useComposerSegments.setState({ byThread: {} });
});

describe('useSubmitComposition — empty serialization, no attachments: complete no-op', () => {
  it('does not append, reset, or clear', () => {
    const { result } = renderHook(() => useSubmitComposition());
    act(() => result.current());

    expect(appendSpy).not.toHaveBeenCalled();
    expect(resetSpy).not.toHaveBeenCalled();
    expect(useComposerSegments.getState().byThread[THREAD_ID]).toBeUndefined();
  });
});

describe('useSubmitComposition — empty serialization with attachments: append still fires', () => {
  it('appends with an empty text part when only resolved attachments are present', () => {
    liveAttachments = [
      {
        id: 'att-only',
        type: 'image',
        name: 'shot.png',
        contentType: 'image/png',
        content: [{ type: 'image', image: 'data:image/png;base64,aGk=' }],
        status: { type: 'requires-action', reason: 'composer-send' },
      },
    ];

    const { result } = renderHook(() => useSubmitComposition());
    act(() => result.current());

    expect(appendSpy).toHaveBeenCalledExactlyOnceWith({
      role: 'user',
      content: [{ type: 'text', text: '' }],
      attachments: [
        {
          id: 'att-only',
          type: 'image',
          name: 'shot.png',
          contentType: 'image/png',
          content: [{ type: 'image', image: 'data:image/png;base64,aGk=' }],
          status: { type: 'complete' },
        },
      ],
      runConfig: { custom: { effort: 'high' } },
    });
  });
});

describe('useCanSubmit — the send button gate, split out of useSubmitComposition', () => {
  it('is false with an empty composer and no segments', () => {
    const { result } = renderHook(() => useCanSubmit());
    expect(result.current).toBe(false);
  });

  it('is true on live text alone', () => {
    liveText = 'typed';
    const { result } = renderHook(() => useCanSubmit());
    expect(result.current).toBe(true);
  });

  it('is true on a committed segment alone, with the live input empty', () => {
    useComposerSegments.getState().append(THREAD_ID, { quote: 'Q1', liveText: 'prose' });
    const { result } = renderHook(() => useCanSubmit());
    expect(result.current).toBe(true);
  });

  it('is true on attachments alone', () => {
    liveAttachments = [{ id: 'att-only', type: 'image', name: 'shot.png', contentType: 'image/png', content: [] }];
    const { result } = renderHook(() => useCanSubmit());
    expect(result.current).toBe(true);
  });

  it.each(['running', 'incomplete'])('blocks both submit paths while a file is %s', (type) => {
    liveText = 'Draft';
    liveAttachments = [{ id: 'att-1', status: { type } }];
    const { result, rerender } = renderHook(() => ({
      canSubmit: useCanSubmit(),
      submit: useSubmitComposition(),
    }));

    expect(result.current.canSubmit).toBe(false);
    act(() => result.current.submit());
    expect(appendSpy).not.toHaveBeenCalled();
    expect(resetSpy).not.toHaveBeenCalled();

    liveAttachments = [];
    rerender();
    expect(result.current.canSubmit).toBe(true);
    act(() => result.current.submit());
    expect(appendSpy).toHaveBeenCalledOnce();
  });

  it('ignores canSend', () => {
    liveCanSend = true;
    const { result } = renderHook(() => useCanSubmit());
    expect(result.current).toBe(false);
  });
});

describe('useSubmitComposition — predicate never reads canSend', () => {
  it('submits on non-empty serialization even though canSend is false', () => {
    liveText = 'typed without canSend';
    liveCanSend = false;

    const { result } = renderHook(() => useSubmitComposition());
    act(() => result.current());

    expect(appendSpy).toHaveBeenCalledOnce();
  });

  it('does not submit on empty serialization + no attachments even though canSend is true', () => {
    liveCanSend = true;

    const { result } = renderHook(() => useSubmitComposition());
    act(() => result.current());

    expect(appendSpy).not.toHaveBeenCalled();
  });
});
