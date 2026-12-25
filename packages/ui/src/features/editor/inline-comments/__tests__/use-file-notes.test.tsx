import { describe, expect, it, vi } from 'vitest';
import { render, renderHook, act } from '@testing-library/react';
import { CmEditorWithComments } from '../CmEditorWithComments';
import { useCommentGutter } from '../use-comment-gutter';
import { useFileNotes, useFileTabNotes, type UseFileNotesResult } from '../use-file-notes';
import { useInlineComments } from '../use-inline-comments';

vi.mock('@assistant-ui/react', async (orig) => ({
  ...(await orig<object>()),
  useAuiState: (select: (state: unknown) => unknown) => select({ threadListItem: { id: 'test' } }),
}));
describe('file notes model', () => {
  it('useInlineComments adds comments with unique ids, then edits and deletes the matching one', () => {
    const { result } = renderHook(() => useInlineComments());
    act(() => {
      result.current.addComment({ startLine: 5, endLine: 5, lineContent: 'const x = 1;' });
      result.current.addComment({ startLine: 7, endLine: 8, lineContent: 'multi' });
    });
    const [first, second] = result.current.comments;
    expect(first).toMatchObject({ startLine: 5, endLine: 5, lineContent: 'const x = 1;', text: '' });
    expect(first!.id).not.toBe(second!.id);

    expect(result.current.getCommentsForLine(8).map((c) => c.id)).toEqual([second!.id]);
    expect(result.current.getCommentsForLine(6)).toEqual([]);

    act(() => result.current.editComment(second!.id, 'my note'));
    expect(result.current.comments.map((c) => c.text)).toEqual(['', 'my note']);

    act(() => result.current.deleteComment(first!.id));
    expect(result.current.comments.map((c) => c.id)).toEqual([second!.id]);
  });

  it('counts notes overlapping a range', () => {
    const { result } = renderHook(() => useFileTabNotes({ filePath: 'a.md' }));

    act(() => {
      result.current.model.addNote({ startLine: 3, endLine: 5, lineContent: 'block' });
    });
    expect(result.current.commentsBar).not.toBeNull();
    expect(result.current.noteCountForLines(1, 2)).toBe(0);
    expect(result.current.noteCountForLines(4, 4)).toBe(1);
    expect(result.current.noteCountForLines(5, 10)).toBe(1);
  });

  // A lifted host (markdown/CSV/SVG) owns the one MessageNotesBar for the whole file tab.
  it('useCommentGutter renders no comments bar when a model is injected, even with notes present', () => {
    const { result } = renderHook(() => {
      const model = useFileNotes();
      return { model, gutter: useCommentGutter({ filePath: 'src/foo.md', model }) };
    });
    act(() => {
      result.current.model.addNote({ startLine: 1, endLine: 1, lineContent: 'a line' });
    });
    expect(result.current.gutter.commentsBar).toBeNull();
  });

  it('a note removed from the model outside the view loses its gutter marker without a remount', () => {
    let model: UseFileNotesResult | undefined;
    function Harness({ mountEditor }: { mountEditor: boolean }) {
      model = useFileNotes();
      if (!mountEditor) return null;
      return (
        <CmEditorWithComments
          value={'line1\nline2\nline3\n'}
          language="plaintext"
          readOnly={false}
          path="test.md"
          filePath="test.md"
          onChange={() => {}}
          model={model}
        />
      );
    }
    const { rerender, container } = render(<Harness mountEditor={false} />);
    let noteId = '';
    act(() => {
      noteId = model!.addNote({ startLine: 1, endLine: 1, lineContent: 'line1' });
    });
    rerender(<Harness mountEditor />);
    expect(container.querySelector('.cm-comment-gutter-marker')).toBeTruthy();

    act(() => model!.deleteNote(noteId));
    rerender(<Harness mountEditor />);
    expect(container.querySelector('.cm-comment-gutter-marker')).toBeNull();
  });
});
