import { describe, expect, it, vi } from 'vitest';
import { render, act } from '@testing-library/react';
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
