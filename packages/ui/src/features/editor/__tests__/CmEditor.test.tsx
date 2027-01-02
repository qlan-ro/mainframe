import { describe, expect, it, vi } from 'vitest';
import { undo } from '@codemirror/commands';
import type { ComponentProps } from 'react';
import { render, screen, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { EditorView, runScopeHandlers } from '@codemirror/view';
import { CmEditor } from '../CmEditor';
import { editorViewKey, useEditorStore } from '@/store/editor';
import { useTheme } from '@/store/theme';
import { activeJumpHistory } from '../lsp/navigation';
import * as surfaceIntents from '@/store/surface-intents';

type Props = ComponentProps<typeof CmEditor>;

function renderEditor(props: Partial<Props> = {}) {
  let view: EditorView | null = null;
  const all: Props = {
    value: 'hello',
    language: 'javascript',
    readOnly: false,
    onChange: () => undefined,
    path: '/test/file.ts',
    onViewReady: (v) => {
      view = v;
    },
    ...props,
  };
  const utils = render(<CmEditor {...all} />);
  const rerender = (next: Partial<Props>) => utils.rerender(<CmEditor {...all} {...next} />);
  return { unmount: utils.unmount, view: () => view!, rerender, root: screen.getByTestId('editor-code') };
}

describe('CmEditor', () => {
  it('mounts the doc as a selectable surface and honours readOnly', () => {
    const { root } = renderEditor({ value: 'const x = 1\n', readOnly: true });
    const content = root.querySelector('.cm-content');
    expect(content?.textContent).toContain('const x = 1');
    expect(root.classList.contains('mf-editor-selectable')).toBe(true);
    // CM6 keeps contenteditable but sets aria-readonly when EditorState.readOnly is on.
    expect(content?.getAttribute('aria-readonly')).toBe('true');
  });

  it('emits onChange for typing but not for an external value-prop update', async () => {
    const onChange = vi.fn();
    const { root, rerender } = renderEditor({ value: '', onChange });
    const content = root.querySelector('.cm-content') as HTMLElement;
    content.focus();
    await userEvent.type(content, 'a');
    expect(onChange).toHaveBeenCalled();

    onChange.mockClear();
    rerender({ value: 'changed on disk' });
    expect(onChange).not.toHaveBeenCalled();
  });

  it.each([
    ['LF without a final newline', 'one\ntwo', 'ONE\ntwo'],
    ['LF with a final newline', 'one\ntwo\n', 'ONE\ntwo\n'],
    ['CRLF without a final newline', 'one\r\ntwo', 'ONE\r\ntwo'],
    ['CRLF with a final newline', 'one\r\ntwo\r\n', 'ONE\r\ntwo\r\n'],
    ['a stray CR before LF', 'one\rtwo\nthree', 'ONE\ntwo\nthree'],
    ['a stray CR before CRLF', 'one\rtwo\r\nthree', 'ONE\r\ntwo\r\nthree'],
    ['a disk reload to CRLF', 'one\ntwo', 'ONE\r\ntwo', 'one\r\ntwo'],
    ['a disk reload to LF', 'one\r\ntwo', 'ONE\ntwo\n', 'one\ntwo\n'],
  ])('keeps line endings in the buffer and on save for %s', (_, value, expected, reload?: string) => {
    const onChange = vi.fn();
    const onSave = vi.fn();
    const { view, rerender } = renderEditor({ value, onChange, onSave });
    if (reload) rerender({ value: reload });
    expect(onChange).not.toHaveBeenCalled();
    act(() => view().dispatch({ changes: { from: 0, to: 3, insert: 'ONE' } }));
    runScopeHandlers(view(), new KeyboardEvent('keydown', { key: 's', ctrlKey: true }), 'editor');
    expect.soft(onChange).toHaveBeenLastCalledWith(expected);
    expect(onSave).toHaveBeenCalledWith(expected);
  });

  it('keeps CRLF after deleting all controlled Markdown text and undoing', () => {
    const value = 'one\r\ntwo';
    const onSave = vi.fn();
    const { view, rerender } = renderEditor({
      value,
      language: 'markdown',
      onSave,
      onChange: (next) => rerender({ value: next }),
    });
    act(() => view().dispatch({ changes: { from: 0, to: view().state.doc.length } }));
    act(() => {
      undo(view());
    });
    runScopeHandlers(view(), new KeyboardEvent('keydown', { key: 's', ctrlKey: true }), 'editor');
    expect(onSave).toHaveBeenCalledWith(value);
  });

  it.each([
    ['one line', 'draft', 'draft\r\nmore'],
    ['old LF text', 'draft\ntext', 'draft\r\ntext\r\nmore'],
  ])('uses the CRLF base when reopening a draft with %s', (_, value, expected) => {
    const onSave = vi.fn();
    const base = 'one\r\ntwo';
    const first = renderEditor({ value: base });
    first.rerender({ value });
    first.unmount();
    const { view } = renderEditor({ value, base, onSave });
    act(() => view().dispatch({ changes: { from: view().state.doc.length, insert: '\nmore' } }));
    runScopeHandlers(view(), new KeyboardEvent('keydown', { key: 's', ctrlKey: true }), 'editor');
    expect(onSave).toHaveBeenCalledWith(expected);
  });

  it('restores selection from store on remount with same path', () => {
    const path = '/test/restore-sel.ts';
    act(() => {
      useEditorStore
        .getState()
        .saveViewState(editorViewKey(path, null), { selectionAnchor: 3, selectionHead: 3, scrollTop: 0 });
    });
    const { view } = renderEditor({ value: 'abcdefghij', path });
    expect(view().state.selection.main.anchor).toBe(3);
    expect(view().state.selection.main.head).toBe(3);
  });

  it.each([
    { name: 'the requested line and character', line: 2, character: 4, expected: 16 },
    { name: 'the line end when the character is past it', line: 1, character: 99, expected: 11 },
  ])('a reveal target moves the cursor to $name, over saved view state', ({ line, character, expected }) => {
    const path = `/test/reveal-${line}.ts`;
    act(() => {
      useEditorStore
        .getState()
        .saveViewState(editorViewKey(path, null), { selectionAnchor: 1, selectionHead: 1, scrollTop: 0 });
      useEditorStore.getState().setRevealTarget(editorViewKey(path, null), { line, character });
    });
    const { view } = renderEditor({ value: 'line0\nline1\nline2 with content\nline3', path });
    expect(view().state.selection.main.head).toBe(expected);
    expect(useEditorStore.getState().consumeRevealTarget(editorViewKey(path, null))).toBeUndefined();
  });

  it('warns instead of throwing when the reveal target is past the end of the doc', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const path = '/test/reveal-out-of-range.ts';
    act(() => useEditorStore.getState().setRevealTarget(editorViewKey(path, null), { line: 50, character: 0 }));
    const { view } = renderEditor({ value: 'one\ntwo', path });
    expect(view().state.selection.main.head).toBe(0);
    expect(warn).toHaveBeenCalledWith('[CmEditor] revealPosition skipped:', expect.any(RangeError));
    warn.mockRestore();
  });

  it('Mod-Alt-ArrowLeft/Right open the previous and next jump-history entries', () => {
    const emitSpy = vi.spyOn(surfaceIntents, 'emitSurfaceIntent');
    act(() => {
      activeJumpHistory().push({ path: '/origin.ts', line: 0, character: 0 });
      activeJumpHistory().push({ path: '/dest.ts', line: 42, character: 5 });
    });
    const { view } = renderEditor({ path: '/dest.ts' });
    // jsdom sets navigator.platform = "" so CM6 treats Mod as Ctrl.
    const press = (key: string, keyCode: number) =>
      act(() => {
        runScopeHandlers(view(), new KeyboardEvent('keydown', { key, keyCode, ctrlKey: true, altKey: true }), 'editor');
      });

    press('ArrowLeft', 37);
    expect(emitSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ type: 'open-file', path: '/origin.ts', line: 0, character: 0 }),
    );
    press('ArrowRight', 39);
    expect(emitSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ type: 'open-file', path: '/dest.ts', line: 42, character: 5 }),
    );
    emitSpy.mockRestore();
  });

  it('reconfigures the CM6 dark flag when System resolves differently after mount', () => {
    act(() => useTheme.setState({ mode: 'system', resolvedMode: 'light' }));
    const { view } = renderEditor();
    expect(view().state.facet(EditorView.darkTheme)).toBe(false);

    act(() => useTheme.setState({ resolvedMode: 'dark' }));
    expect(view().state.facet(EditorView.darkTheme)).toBe(true);
    expect(useTheme.getState().mode).toBe('system');

    act(() => useTheme.setState({ resolvedMode: 'light' }));
    expect(view().state.facet(EditorView.darkTheme)).toBe(false);
  });

  it('applies a new extraExtensions array when the prop changes after mount', () => {
    const marker = EditorView.editorAttributes.of({ class: 'test-extra-marker' });
    const { root, rerender } = renderEditor({ extraExtensions: undefined });
    const cmRoot = root.querySelector('.cm-editor') as HTMLElement;
    expect(cmRoot.classList.contains('test-extra-marker')).toBe(false);

    rerender({ extraExtensions: [marker] });
    expect(cmRoot.classList.contains('test-extra-marker')).toBe(true);
  });
});
