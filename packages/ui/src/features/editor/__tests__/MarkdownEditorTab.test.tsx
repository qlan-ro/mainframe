// CmEditor is not mocked: Source assertions need a real gutter to click and a document to edit.
import { useState } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render as rtlRender, screen, fireEvent } from '@testing-library/react';
import { TooltipProvider } from '@/components/ui/tooltip';
import { MarkdownEditorTab } from '../MarkdownEditorTab';
import { usePendingNotesStore } from '../inline-comments/pending-notes-store';

// ViewerShell's Reveal in Finder button reads the active daemon.
vi.mock('@/lib/daemon/use-daemon-is-local', () => ({ useDaemonIsLocal: () => true }));

vi.mock('@/store/surface-intents', () => ({
  emitSurfaceIntent: vi.fn(),
}));

import { draftItemsOf, useDraftContent } from '@/features/chat/composer/draft-content/draft-content-store';
vi.mock('@assistant-ui/react', async (orig) => ({
  ...(await orig<object>()),
  useAuiState: (select: (state: unknown) => unknown) => select({ threadListItem: { id: 'test' } }),
}));
const render = (ui: Parameters<typeof rtlRender>[0], options?: Parameters<typeof rtlRender>[1]) =>
  rtlRender(ui, { wrapper: TooltipProvider, ...options });

// Distinct single-line blocks so each has an unambiguous md-note-* testid:
// h1 at line 1, "First paragraph." at line 3, "Second paragraph." at line 5.
const MD = '# Title\n\nFirst paragraph.\n\nSecond paragraph.\n';

/** Controlled harness: lets a test edit the document like a real save/reload would. */
function Harness({ initialValue }: { initialValue: string }) {
  const [value, setValue] = useState(initialValue);
  return (
    <>
      <button data-testid="prepend-two-lines" onClick={() => setValue((v) => `L0\nL0b\n${v}`)}>
        prepend
      </button>
      <MarkdownEditorTab value={value} path="/notes.md" onChange={setValue} />
    </>
  );
}

function toSource() {
  fireEvent.click(screen.getByTestId('markdown-source-toggle'));
}
function toPreview() {
  fireEvent.click(screen.getByTestId('markdown-preview-toggle'));
}

/** Clicks the CM6 gutter's add-button for a 1-based document line (real gutter, jsdom-clickable regardless of hover-only visual opacity). */
function addNoteInSource(line: number) {
  const buttons = document.querySelectorAll('.cm-comment-gutter-add');
  const target = buttons[line - 1];
  if (!target) throw new Error(`no gutter row for line ${line}`);
  fireEvent.click(target);
}

function typeDraft(text: string) {
  fireEvent.change(screen.getByTestId('editor-comment-widget-input'), { target: { value: text } });
}

beforeEach(() => {
  useDraftContent.setState({ byThread: {} });
  usePendingNotesStore.setState({ bySession: {} });
});
describe('MarkdownEditorTab — modes', () => {
  it.each([
    { readOnly: undefined, expected: false },
    { readOnly: true, expected: true },
  ])('switches Preview -> Source -> Preview with readOnly=$expected in Source', ({ readOnly, expected }) => {
    render(<MarkdownEditorTab value={MD} path="/notes.md" onChange={() => {}} readOnly={readOnly} />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Title');

    toSource();
    expect(screen.queryByTestId('markdown-preview')).toBeNull();
    expect(document.querySelector('.cm-content')?.getAttribute('aria-readonly') === 'true').toBe(expected);

    toPreview();
    expect(screen.getByTestId('markdown-preview')).toBeTruthy();
  });
});

describe('MarkdownEditorTab — cross-surface notes', () => {
  it('notes and drafts cross Preview and Source, and only added notes join the message', async () => {
    render(<Harness initialValue={MD} />);

    // Created first but at the HIGHEST line — the submit order must not be insertion order.
    fireEvent.click(screen.getByTestId('md-note-add-5-5'));
    expect(screen.getByTestId('editor-comment-widget')).toHaveTextContent('Paragraph 2');
    typeDraft('preview note');

    toSource();
    expect(screen.getAllByText('Not in your message')).toHaveLength(1);
    addNoteInSource(1);
    typeDraft('source note');

    toPreview();
    expect(screen.getByTestId('md-note-marker-1-1')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('md-note-marker-5-5'));
    expect(screen.getByTestId('editor-comment-widget-input')).toHaveValue('preview note');

    fireEvent.click(screen.getByTestId('editor-comment-widget-save'));
    expect(draftItemsOf('test')).toMatchObject([{ note: 'preview note', startLine: 5 }]);
  });
  it('inserting two lines above a note in Source moves its marker and submitted line, quote unchanged', async () => {
    render(<Harness initialValue={MD} />);

    toSource();
    // Line 3 is "First paragraph." — the 3rd gutter row.
    addNoteInSource(3);
    typeDraft('about this paragraph');

    fireEvent.click(screen.getByTestId('prepend-two-lines'));

    toPreview();
    expect(screen.queryByTestId('md-note-marker-3-3')).toBeNull();
    expect(screen.getByTestId('md-note-marker-5-5')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('md-note-marker-5-5'));
    fireEvent.click(screen.getByTestId('editor-comment-widget-save'));
    expect(draftItemsOf('test')).toMatchObject([
      { note: 'about this paragraph', lineContent: 'First paragraph.', startLine: 5 },
    ]);
  });
});
it('shows a chip only while the file has unsaved edits', () => {
  const tab = (dirty: boolean) => <MarkdownEditorTab value={MD} path="/notes.md" onChange={vi.fn()} dirty={dirty} />;
  const { rerender } = render(tab(false));
  expect(screen.queryByTestId('editor-save-status')).toBeNull();
  rerender(tab(true));
  expect(screen.getByTestId('editor-save-status')).toHaveTextContent('unsaved');
});
