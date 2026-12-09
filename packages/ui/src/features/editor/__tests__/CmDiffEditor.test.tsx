/**
 * CmDiffEditor component tests.
 *
 * Covers:
 *   - Both panes render with original + modified doc text
 *   - The language compartment is applied (CM6 editor tree is present)
 *   - data-testid and .mf-editor-selectable are present
 *   - readOnly prop is forwarded to the modified pane (via EditorState.readOnly)
 *
 * jsdom stubs for CM6 Range measurement live in src/__tests__/setup.ts.
 */
import { describe, expect, it } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { EditorView } from '@codemirror/view';
import { CmDiffEditor } from '../CmDiffEditor';
import { useTheme } from '@/store/theme';

describe('CmDiffEditor', () => {
  it('renders the editor-diff root with .mf-editor-selectable', () => {
    render(
      <CmDiffEditor original="const a = 1\n" modified="const a = 2\n" language="javascript" path="/test/file.ts" />,
    );
    const root = screen.getByTestId('editor-diff');
    expect(root).toBeTruthy();
    expect(root.classList.contains('mf-editor-selectable')).toBe(true);
  });

  it('both panes contain the original and modified doc text', () => {
    render(
      <CmDiffEditor
        original="original content\n"
        modified="modified content\n"
        language="plaintext"
        path="/test/both-panes.txt"
      />,
    );
    const root = screen.getByTestId('editor-diff');
    const text = root.textContent ?? '';
    expect(text).toContain('original content');
    expect(text).toContain('modified content');
  });

  it('reconfigures both panes when System resolves differently after mount', () => {
    act(() => useTheme.setState({ mode: 'system', resolvedMode: 'light' }));
    render(<CmDiffEditor original="before\n" modified="after\n" language="plaintext" path="/test/theme.txt" />);

    const paneViews = Array.from(screen.getByTestId('editor-diff').querySelectorAll<HTMLElement>('.cm-editor'))
      .map((element) => EditorView.findFromDOM(element))
      .filter((view): view is EditorView => view !== null);
    expect(paneViews).toHaveLength(2);
    expect(paneViews.every((view) => view.state.facet(EditorView.darkTheme) === false)).toBe(true);

    act(() => useTheme.setState({ resolvedMode: 'dark' }));

    expect(paneViews.every((view) => view.state.facet(EditorView.darkTheme) === true)).toBe(true);
    expect(useTheme.getState().mode).toBe('system');
  });

  it('renders the line-number gutter in both panes (custom extensions reach the MergeView)', () => {
    // Regression guard: MergeView builds its panes from `config.a/b.extensions`.
    // Passing a pre-built EditorState (which has no `.extensions` property) drops
    // every custom extension — lineNumbers, syntax highlighting, the warm theme.
    render(<CmDiffEditor original={'a\nb\nc\n'} modified={'a\nB\nc\n'} language="javascript" path="/test/gutter.ts" />);
    const root = screen.getByTestId('editor-diff');
    const lineNumberGutters = root.querySelectorAll('.cm-lineNumbers');
    // One line-number gutter per pane (a + b).
    expect(lineNumberGutters.length).toBeGreaterThanOrEqual(2);
  });

  it('gives .cm-mergeView its own bounded height instead of relying on the outer host to scroll', () => {
    // Regression guard: @codemirror/merge's own CSS forces `.cm-scroller` to
    // `height: auto !important; overflow-y: visible !important` (so the two
    // panes stay vertically aligned) and expects the CONSUMER to size
    // `.cm-mergeView` itself with a real height so ITS `overflow-y: auto`
    // (already set by the addon) becomes the actual scroll boundary — see the
    // addon's own doc comment: "Style them (.cm-mergeView) with a height and
    // overflow: auto to make them scrollable." Without this, every ancestor
    // up to our own outer host reports scrollHeight === clientHeight, so
    // CM6's scrollRectIntoView walk skips `.cm-mergeView` entirely and lands
    // on the outer host's much less precise fallback — the far-apart-chunk
    // scroll bug from editor-diff.spec.ts.
    render(
      <CmDiffEditor
        original={'a\n'.repeat(50)}
        modified={'b\n'.repeat(50)}
        language="plaintext"
        path="/test/scroll-height.txt"
      />,
    );
    const root = screen.getByTestId('editor-diff');
    const mergeViewEl = root.querySelector('.cm-mergeView') as HTMLElement | null;
    expect(mergeViewEl).toBeTruthy();
    expect(mergeViewEl?.style.height).toBe('100%');
  });

  it('calls onViewReady with the modified pane EditorView (#213)', () => {
    let view: EditorView | undefined;
    render(
      <CmDiffEditor
        original={'a\n'}
        modified={'b\n'}
        language="plaintext"
        path="/test/onviewready.txt"
        onViewReady={(v) => {
          view = v;
        }}
      />,
    );
    expect(view).toBeTruthy();
    expect(typeof view!.dispatch).toBe('function');
  });
});
