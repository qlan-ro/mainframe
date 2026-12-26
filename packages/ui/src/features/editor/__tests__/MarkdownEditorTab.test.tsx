// CmEditor is not mocked: Source assertions need a real gutter to click and a document to edit.
import { useState } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render as rtlRender, screen, fireEvent, act } from '@testing-library/react';
import { TooltipProvider } from '@/components/ui/tooltip';
import { MarkdownEditorTab } from '../MarkdownEditorTab';

// ViewerShell's Reveal in Finder button reads the active daemon.
vi.mock('@/lib/daemon/use-daemon-is-local', () => ({ useDaemonIsLocal: () => true }));

vi.mock('@/store/surface-intents', () => ({
  emitSurfaceIntent: vi.fn(),
}));

const mockSendReview = vi.fn<(reviews: { items: unknown[] }[]) => Promise<'held' | 'no-session'>>();

vi.mock('../inline-comments/use-send-review', () => ({
  useSendReview: () => mockSendReview,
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
  fireEvent.click(screen.getByTestId('markdown-mode-edit'));
}
function toPreview() {
  fireEvent.click(screen.getByTestId('markdown-mode-preview'));
}

/** Clicks the CM6 gutter's add-button for a 1-based document line (real gutter, jsdom-clickable regardless of hover-only visual opacity). */
function addNoteInSource(line: number) {
  const buttons = document.querySelectorAll('.cm-comment-gutter-add, .cm-comment-gutter-marker');
  const target = buttons[line - 1];
  if (!target) throw new Error(`no gutter row for line ${line}`);
  fireEvent.click(target);
}

function typeDraft(text: string) {
  fireEvent.change(screen.getByTestId('editor-comment-widget-input'), { target: { value: text } });
}

beforeEach(() => {
  mockSendReview.mockReset();
  mockSendReview.mockResolvedValue('held');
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
  it('notes and drafts cross Preview and Source, then submit as one message ascending by line', async () => {
    render(<Harness initialValue={MD} />);

    // Created first but at the HIGHEST line — the submit order must not be insertion order.
    fireEvent.click(screen.getByTestId('md-note-add-5-5'));
    typeDraft('preview note');

    toSource();
    expect(document.querySelectorAll('.cm-comment-gutter-marker')).toHaveLength(1);
    addNoteInSource(1);
    typeDraft('source note');

    toPreview();
    expect(screen.getByTestId('md-note-marker-1-1')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('md-note-marker-5-5'));
    expect(screen.getByTestId('editor-comment-widget-input')).toHaveValue('preview note');

    await act(async () => {
      fireEvent.click(screen.getByTestId('editor-submit-review-btn'));
    });

    expect(mockSendReview).toHaveBeenCalledTimes(1);
    const [{ items }] = mockSendReview.mock.calls[0]![0] as [{ items: unknown[] }];
    expect(items).toEqual([
      expect.objectContaining({ startLine: 1, endLine: 1, comment: 'source note' }),
      expect.objectContaining({ startLine: 5, endLine: 5, comment: 'preview note' }),
    ]);
  });

  it('with no active session, submit is a no-op and every note and draft survives', async () => {
    mockSendReview.mockResolvedValue('no-session');
    render(<Harness initialValue={MD} />);

    fireEvent.click(screen.getByTestId('md-note-add-3-3'));
    expect(screen.getByTestId('editor-submit-review-btn')).toBeDisabled();
    typeDraft('keep me');

    await act(async () => {
      fireEvent.click(screen.getByTestId('editor-submit-review-btn'));
    });

    expect(mockSendReview).toHaveBeenCalledTimes(1);
    // The note is still present and its draft intact.
    fireEvent.click(screen.getByTestId('md-note-marker-3-3'));
    expect(screen.getByTestId('editor-comment-widget-input')).toHaveValue('keep me');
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
    expect(screen.getByTestId('editor-comment-widget-snippet').textContent).toContain('First paragraph.');

    await act(async () => {
      fireEvent.click(screen.getByTestId('editor-submit-review-btn'));
    });
    const [{ items }] = mockSendReview.mock.calls[0]![0] as [{ items: unknown[] }];
    expect(items).toEqual([
      expect.objectContaining({
        startLine: 5,
        endLine: 5,
        lineContent: 'First paragraph.',
        comment: 'about this paragraph',
      }),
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
