import { describe, expect, it, vi } from 'vitest';
import { Chunk } from '@codemirror/merge';
import { render, renderHook, act } from '@testing-library/react';
import { CmEditorWithComments } from '../CmEditorWithComments';
import { useFileNotes, type UseFileNotesResult } from '../use-file-notes';

vi.mock('@assistant-ui/react', async (orig) => ({
  ...(await orig<object>()),
  useAuiState: (select: (state: unknown) => unknown) => select({ threadListItem: { id: 'test' } }),
}));
describe('file notes model', () => {
  it('a note removed from the model outside the view loses its row without a remount', () => {
    let model: UseFileNotesResult | undefined;
    function Harness({ mountEditor }: { mountEditor: boolean }) {
      model = useFileNotes({ filePath: 'test.md', source: 'line1\nline2\nline3\n' });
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
    act(() => model!.setText(noteId, 'why'));
    rerender(<Harness mountEditor />);
    expect(container.querySelector('[data-testid^="editor-note-row-"]')).toBeTruthy();

    act(() => model!.deleteNote(noteId));
    rerender(<Harness mountEditor />);
    expect(container.querySelector('[data-testid^="editor-note-row-"]')).toBeNull();
  });
});

it('places comments once for each version even while typing', () => {
  using comparisons = vi.spyOn(Chunk, 'build');
  const { result, rerender } = renderHook((source: string) => useFileNotes({ filePath: 'comments.ts', source }), {
    initialProps: 'alpha\nbeta\n',
  });
  let id = '';
  act(() => {
    id = result.current.addNote({ startLine: 2, endLine: 2, lineContent: 'beta' });
    result.current.addNote({ startLine: 1, endLine: 1, lineContent: 'alpha' });
  });
  rerender('first\nalpha\nbeta\n');
  for (const text of ['a', 'ab', 'abc']) act(() => result.current.setText(id, text));
  expect(result.current.getNotesForLine(3)[0]).toMatchObject({ id, text: 'abc' });
  rerender('another\nfirst\nalpha\nbeta\n');
  expect(result.current.getNotesForLine(4)[0]).toMatchObject({ id, text: 'abc' });
  expect(comparisons).toHaveBeenCalledTimes(2);
});
