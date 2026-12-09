// @vitest-environment jsdom
/**
 * useFileTabNotes — the composition hook for the three lifted hosts.
 *
 * The plan names five return keys (model, gutterProps, submitBar,
 * noteCountForLines, openNote); this also returns openNoteId, since a
 * Preview block or CSV row has no CM6 widget to track its own open/closed
 * state and something has to carry it (see use-file-notes.ts's doc comment).
 */
import { describe, expect, it, vi } from 'vitest';
import { renderHook, act, render, screen } from '@testing-library/react';
import { useFileTabNotes } from '../use-file-notes';

const mockSendReview = vi.fn().mockResolvedValue('sent');
vi.mock('../use-send-review', () => ({
  useSendReview: () => mockSendReview,
}));

describe('useFileTabNotes', () => {
  it('has no submit bar when there are no notes', () => {
    const { result } = renderHook(() => useFileTabNotes({ filePath: 'a.md' }));
    expect(result.current.submitBar).toBeNull();
  });

  it('noteCountForLines counts notes overlapping the given range', () => {
    const { result } = renderHook(() => useFileTabNotes({ filePath: 'a.md' }));

    act(() => {
      result.current.model.addNote({ startLine: 3, endLine: 5, lineContent: 'block' });
    });

    expect(result.current.noteCountForLines(1, 2)).toBe(0);
    expect(result.current.noteCountForLines(4, 4)).toBe(1);
    expect(result.current.noteCountForLines(5, 10)).toBe(1);
  });

  it('renders a submit bar reflecting the owned note set once notes exist', () => {
    const { result } = renderHook(() => useFileTabNotes({ filePath: 'a.md' }));

    act(() => {
      result.current.model.addNote({ startLine: 1, endLine: 1, lineContent: 'x' });
    });

    render(<>{result.current.submitBar}</>);
    expect(screen.getByTestId('editor-submit-review')).toHaveTextContent('0 of 1 agent note filled');
  });
});
