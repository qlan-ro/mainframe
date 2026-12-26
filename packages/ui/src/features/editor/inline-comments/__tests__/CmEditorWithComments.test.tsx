import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render as rtlRender, screen, fireEvent, act } from '@testing-library/react';
import type { EditorView } from '@codemirror/view';
import { TooltipProvider } from '@/components/ui/tooltip';
import { getCommentsFromState } from '../comment-gutter';

import { draftItemsOf, useDraftContent } from '@/features/chat/composer/draft-content/draft-content-store';
vi.mock('@assistant-ui/react', async (orig) => ({
  ...(await orig<object>()),
  useAuiState: (select: (state: unknown) => unknown) => select({ threadListItem: { id: 'test' } }),
}));
import { CmEditorWithComments } from '../CmEditorWithComments';
import { usePendingNotesStore } from '../pending-notes-store';
import { CmDiffEditorWithComments } from '../CmDiffEditorWithComments';

const DOC = 'line one\nline two\nline three\n';

function renderEditor(onViewReady?: (view: EditorView) => void) {
  return rtlRender(
    <CmEditorWithComments
      value={DOC}
      path="src/foo.ts"
      filePath="src/foo.ts"
      language="typescript"
      readOnly={false}
      onChange={() => {}}
      onViewReady={onViewReady}
    />,
    { wrapper: TooltipProvider },
  );
}

const openNote = (line: number) => fireEvent.click(document.querySelectorAll('.cm-comment-gutter-add')[line - 1]!);

/** Opens (or adds) the note on a 1-based line and types into the only open widget. */
function typeNote(line: number, text: string, save = false) {
  openNote(line);
  fireEvent.change(screen.getByTestId('editor-comment-widget-input'), { target: { value: text } });
  if (save) fireEvent.click(screen.getByTestId('editor-comment-widget-save'));
}

beforeEach(() => {
  useDraftContent.setState({ byThread: {} });
  usePendingNotesStore.setState({ bySession: {} });
});
describe('CmEditorWithComments', () => {
  it('keeps saved notes in the message across tabs, edits in place and clears on send', () => {
    const first = renderEditor();
    typeNote(1, 'saved one', true);
    typeNote(3, 'note three', true);
    first.unmount();
    renderEditor();
    fireEvent.click(screen.getByText('saved one'));
    fireEvent.change(screen.getByTestId('editor-comment-widget-input'), { target: { value: 'edited' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add to message' }));
    expect(draftItemsOf('test')).toMatchObject([
      { filePath: 'src/foo.ts', startLine: 1, lineContent: 'line one', note: 'edited' },
      { startLine: 3, note: 'note three' },
    ]);
    act(() => useDraftContent.getState().clear('test'));
    expect(screen.queryByText('edited')).toBeNull();
  });
  it('keeps a comment that was typed and not added, says so, and adds it from its row', () => {
    const first = renderEditor();
    typeNote(1, 'half a thought');
    fireEvent.keyDown(screen.getByTestId('editor-comment-widget-input'), { key: 'Escape' });
    expect(screen.getByText('Not in your message')).toBeInTheDocument();
    expect(draftItemsOf('test')).toEqual([]);
    first.unmount();
    renderEditor();
    expect(screen.getByText('half a thought')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(draftItemsOf('test')).toMatchObject([{ startLine: 1, lineContent: 'line one', note: 'half a thought' }]);
    expect(screen.queryByText('Not in your message')).toBeNull();
    expect(document.activeElement).toHaveClass('cm-content');
  });
  it('keeps an edit to an added comment beside the one in the message, also once that one is sent', () => {
    const first = renderEditor();
    typeNote(2, 'as sent', true);
    typeNote(2, 'as edited');
    first.unmount();
    renderEditor();
    expect(screen.getByText('as edited')).toBeInTheDocument();
    expect(screen.getByText('Edit not in your message')).toBeInTheDocument();
    expect(draftItemsOf('test')).toMatchObject([{ note: 'as sent' }]);
    act(() => useDraftContent.getState().clear('test'));
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(draftItemsOf('test')).toMatchObject([{ startLine: 2, note: 'as edited' }]);
  });
  it('counts a comment’s line in the text on screen, not in the text the file was opened with', () => {
    let view: EditorView | undefined;
    const editor = (liveText: string) => (
      <CmEditorWithComments
        value={DOC}
        liveText={liveText}
        path="src/foo.ts"
        filePath="src/foo.ts"
        language="typescript"
        readOnly={false}
        onChange={() => {}}
        onViewReady={(ready) => (view = ready)}
      />
    );
    const { rerender } = rtlRender(editor(DOC), { wrapper: TooltipProvider });
    const added = 'a\nb\nc\nd\ne\n';
    act(() => view!.dispatch({ changes: { from: 0, insert: added } }));
    rerender(editor(added + DOC));
    typeNote(7, 'on line two', true);
    expect(draftItemsOf('test')).toMatchObject([{ startLine: 7, lineContent: 'line two' }]);
    act(() => view!.dispatch({ changes: { from: 0, insert: 'top\n' } }));
    rerender(editor('top\n' + added + DOC));
    expect(draftItemsOf('test')).toMatchObject([{ startLine: 8 }]);
    expect(getCommentsFromState(view!.state)).toEqual([expect.objectContaining({ startLine: 8 })]);
  });
  it('Remove takes a note off its line, and closing a blank one leaves nothing behind', () => {
    renderEditor();
    typeNote(1, 'wrong', true);
    openNote(1);
    fireEvent.click(screen.getByTestId('editor-comment-widget-remove'));
    openNote(2);
    fireEvent.keyDown(screen.getByTestId('editor-comment-widget-input'), { key: 'Escape' });
    expect(document.querySelectorAll('[data-testid^="editor-note-row-"]')).toHaveLength(0);
    expect(screen.queryByTestId('editor-submit-review')).toBeNull();
  });

  it('a gutter press ignores a previous selection', () => {
    let view: EditorView | undefined;
    renderEditor((v) => (view = v));
    act(() => view!.dispatch({ selection: { anchor: 0, head: 'line one\nline two'.length } }));
    openNote(2);
    expect(getCommentsFromState(view!.state)).toEqual([expect.objectContaining({ startLine: 2, endLine: 2 })]);
    expect(screen.queryByTestId('editor-comment-widget-snippet')).toBeNull();
  });

  it('installs exactly one annotation gutter in the diff viewer, on the modified pane', () => {
    rtlRender(
      <CmDiffEditorWithComments
        original={'a\nb\n'}
        modified={'a\nB\n'}
        language="plaintext"
        path="/t.txt"
        filePath="t.txt"
      />,
    );
    expect(screen.getByTestId('editor-diff').querySelectorAll('.cm-comment-gutter')).toHaveLength(1);
  });
});
