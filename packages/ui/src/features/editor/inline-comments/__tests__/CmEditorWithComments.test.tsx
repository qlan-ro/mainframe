import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render as rtlRender, screen, fireEvent, act } from '@testing-library/react';
import type { EditorView } from '@codemirror/view';
import { TooltipProvider } from '@/components/ui/tooltip';
import { getCommentsFromState } from '../comment-gutter';

const mockSendReview = vi.fn();
vi.mock('../use-send-review', () => ({ useSendReview: () => mockSendReview }));

import { CmEditorWithComments } from '../CmEditorWithComments';
import { CmDiffEditorWithComments } from '../CmDiffEditorWithComments';

const DOC = 'line one\nline two\nline three\n';

function renderEditor(onViewReady?: (view: EditorView) => void) {
  rtlRender(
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

const openNote = (line: number) =>
  fireEvent.click(document.querySelectorAll('.cm-comment-gutter-add, .cm-comment-gutter-marker')[line - 1]!);

/** Opens (or adds) the note on a 1-based line and types into the only open widget. */
function typeNote(line: number, text: string, save = false) {
  openNote(line);
  fireEvent.change(screen.getByTestId('editor-comment-widget-input'), { target: { value: text } });
  if (save) fireEvent.click(screen.getByTestId('editor-comment-widget-save'));
}

beforeEach(() => {
  mockSendReview.mockReset();
  mockSendReview.mockResolvedValue('held');
});

describe('CmEditorWithComments', () => {
  it('submits every non-empty note, an open draft winning over saved text', async () => {
    renderEditor();
    typeNote(1, 'saved one', true);
    typeNote(3, 'note three', true);
    typeNote(1, 'draft one');
    openNote(2);
    expect(document.querySelectorAll('.cm-comment-gutter-marker')).toHaveLength(3);
    await act(async () => {
      fireEvent.click(screen.getByTestId('editor-submit-review-btn'));
    });
    expect(mockSendReview).toHaveBeenCalledExactlyOnceWith([
      {
        filePath: 'src/foo.ts',
        items: [
          { startLine: 1, endLine: 1, lineContent: 'line one', comment: 'draft one' },
          { startLine: 3, endLine: 3, lineContent: 'line three', comment: 'note three' },
        ],
      },
    ]);
  });

  it('per-comment Send sends ONLY that note and removes only it', async () => {
    renderEditor();
    typeNote(1, 'keep me', true);
    typeNote(3, 'send me');
    await act(async () => {
      fireEvent.click(screen.getByTestId('editor-comment-widget-send'));
    });
    expect(mockSendReview).toHaveBeenCalledExactlyOnceWith([
      { filePath: 'src/foo.ts', items: [{ startLine: 3, endLine: 3, lineContent: 'line three', comment: 'send me' }] },
    ]);
    expect(document.querySelectorAll('.cm-comment-gutter-marker')).toHaveLength(1);
  });

  it('Remove takes a note off its line, and closing a blank one leaves nothing behind', () => {
    renderEditor();
    typeNote(1, 'wrong', true);
    openNote(1);
    fireEvent.click(screen.getByTestId('editor-comment-widget-remove'));
    openNote(2);
    fireEvent.click(screen.getByTestId('editor-comment-widget-cancel'));
    expect(document.querySelectorAll('.cm-comment-gutter-marker')).toHaveLength(0);
    expect(screen.queryByTestId('editor-submit-review')).toBeNull();
  });

  it('a gutter add over a multi-line selection anchors the note at both its first and last line', () => {
    let view: EditorView | undefined;
    renderEditor((v) => (view = v));
    act(() => view!.dispatch({ selection: { anchor: 0, head: 'line one\nline two'.length } }));
    openNote(2);
    expect(getCommentsFromState(view!.state)).toEqual([expect.objectContaining({ startLine: 1, endLine: 2 })]);
    expect(screen.getByTestId('editor-comment-widget-snippet')).toHaveTextContent('line two');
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
