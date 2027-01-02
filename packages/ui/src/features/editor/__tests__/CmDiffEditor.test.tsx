import { describe, expect, it } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { EditorView } from '@codemirror/view';
import { CmDiffEditor } from '../CmDiffEditor';
import { useTheme } from '@/store/theme';

describe('CmDiffEditor', () => {
  it('renders both sides with custom extensions and a bounded, selectable merge view', () => {
    let ready: EditorView | undefined;
    render(
      <CmDiffEditor
        original={'original\nb\nc\n'}
        modified={'modified\nB\nc\n'}
        language="javascript"
        path="/t.ts"
        onViewReady={(view) => (ready = view)}
      />,
    );
    // The comment gutter resolves ranges against this view, so it must be the modified pane.
    expect(ready?.state.doc.toString()).toBe('modified\nB\nc\n');
    const root = screen.getByTestId('editor-diff');
    expect(root.classList.contains('mf-editor-selectable')).toBe(true);
    expect(root.textContent).toContain('original');
    expect(root.textContent).toContain('modified');
    // MergeView builds panes from config.a/b.extensions; a pre-built EditorState drops them all.
    expect(root.querySelectorAll('.cm-lineNumbers').length).toBeGreaterThanOrEqual(2);
    // @codemirror/merge expects the consumer to size .cm-mergeView so it becomes the scroll boundary.
    expect(root.querySelector<HTMLElement>('.cm-mergeView')?.style.height).toBe('100%');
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
});

it('counts six small changes far apart in a long file', () => {
  const lines = Array.from({ length: 1600 }, (_, i) => 'const value' + i + ' = 1;');
  const original = lines.join('\n');
  for (const line of [2, 320, 640, 960, 1280, 1595]) lines[line] = 'const value' + line + ' = 2;';
  let count, stats;
  render(
    <CmDiffEditor
      original={original}
      modified={lines.join('\n')}
      language="plaintext"
      path="data.txt"
      onChunksChange={(n) => (count = n)}
      onStats={(v) => (stats = v)}
    />,
  );
  expect(count).toBe(6);
  expect(stats).toEqual({ additions: 6, deletions: 6 });
});
