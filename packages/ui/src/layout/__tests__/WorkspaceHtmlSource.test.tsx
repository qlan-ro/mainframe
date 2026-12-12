import {
  editor,
  fetchFile,
  file,
  loaded,
  markup,
  open,
  pane,
  save,
  saveKey,
  show,
  source,
} from './workspace-html-harness';
import { undo } from '@codemirror/commands';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it } from 'vitest';
import { useLayoutStore } from '@/store/layout';
import { emitSurfaceIntent } from '@/store/surface-intents';

const alias = 'docs/../' + file;
const absolute = '/repo/wt/' + file;
const jump = (path: string) => act(() => emitSurfaceIntent({ type: 'open-file', path, line: 3, character: 2 }));

it('keeps an unfinished source review across preview and discards it on source close', async () => {
  open();
  render(show());
  await loaded(markup);
  source();
  await editor();
  fireEvent.click(document.querySelector('.cm-comment-gutter-add')!);
  fireEvent.change(screen.getByTestId('editor-comment-widget-input'), { target: { value: 'Check heading' } });
  open();
  expect(screen.queryByTestId('editor-code')).toBeNull();
  source();
  await editor();
  expect(screen.getByTestId('editor-submit-review-btn')).toBeEnabled();
  fireEvent.click(document.querySelector('.cm-comment-gutter-marker')!);
  expect(screen.getByTestId('editor-comment-widget-input')).toHaveValue('Check heading');
  act(() => useLayoutStore.getState().closeRunTab(pane().id, pane().active!));
  source();
  await editor();
  expect(screen.queryByTestId('editor-submit-review-btn')).toBeNull();
  expect(document.querySelector('.cm-comment-gutter-marker')).toBeNull();
});

it.each([
  [alias, absolute],
  [absolute, alias],
])('reuses the authorized preview and draft for %s then %s', async (first, second) => {
  open(first);
  render(show());
  await loaded(markup);
  const preview = pane().active;
  source();
  const view = await editor();
  const original = pane().active;
  act(() => view.dispatch({ changes: { from: 0, insert: 'Draft' } }));
  open(second);
  await waitFor(() => expect(pane().active).toBe(preview));
  jump(second);
  const draft = await editor();
  expect(draft.state.doc.toString()).toBe('Draft' + markup);
  expect(draft.state.selection.main.head).toBe(('Draft' + markup).indexOf('Worktree'));
  expect(pane().active).toBe(original);
  expect(pane().tabs).toHaveLength(2);
  await saveKey(draft);
  expect(save).toHaveBeenCalledExactlyOnceWith(4321, 'p', file, 'Draft' + markup, 'c');
});

it('uses the authorized symlink destination for editing and keeps external aliases read-only', async () => {
  jump(file);
  render(show());
  const view = await editor();
  act(() => view.dispatch({ changes: { from: 0, insert: 'Draft' } }));
  const target = 'elsewhere/' + file;
  fetchFile.mockReturnValueOnce(
    Response.json({
      success: true,
      data: { absolutePath: '/repo/wt/' + target, access: 'worktree', content: markup + ' other' },
    }),
  );
  jump(alias);
  const linked = await editor();
  expect(linked.state.doc.toString()).toBe(markup + ' other');
  await saveKey(linked);
  expect(save).toHaveBeenCalledExactlyOnceWith(4321, 'p', target, markup + ' other', 'c');
  fetchFile.mockReturnValueOnce(
    Response.json({ success: true, data: { absolutePath: absolute, access: 'external', content: markup } }),
  );
  jump('/external/' + file);
  const external = await editor();
  expect(external.state.readOnly).toBe(true);
  expect(external.state.doc.toString()).toBe(markup);
  expect(pane().tabs).toHaveLength(3);
});

it.each([
  { name: 'different text', content: markup + ' other' },
  { name: 'identical text', content: 'Draft' + markup },
])('keeps edits and undo with the verified file when an alias switches to a file with $name', async ({ content }) => {
  jump(alias);
  render(show());
  const view = await editor();
  act(() => view.dispatch({ changes: { from: 0, insert: 'Draft' } }));
  fireEvent.click(document.querySelector('.cm-comment-gutter-add')!);
  fireEvent.change(screen.getByTestId('editor-comment-widget-input'), { target: { value: 'Original file only' } });
  open();
  await loaded(markup);
  fetchFile.mockReturnValueOnce(
    Response.json({
      success: true,
      data: { absolutePath: '/repo/wt/different.html', access: 'worktree', content },
    }),
  );
  jump(alias);
  const replacement = await editor();
  expect(replacement.state.doc.toString()).toBe(content);
  expect(undo(replacement)).toBe(false);
  expect(screen.queryByTestId('editor-submit-review-btn')).toBeNull();
  jump(absolute);
  expect((await editor()).state.doc.toString()).toBe('Draft' + markup);
});

it('preserves the cursor and undo history when source reopens through another alias', async () => {
  jump(alias);
  render(show());
  const view = await editor();
  act(() => view.dispatch({ changes: { from: 0, insert: 'Draft' }, selection: { anchor: 4 } }));
  const original = pane().active;
  act(() => emitSurfaceIntent({ type: 'open-file', path: absolute, source: true }));
  await waitFor(() => expect(pane().active).toBe(original));
  const reopened = await editor();
  expect(reopened.state.selection.main.head).toBe(4);
  act(() => {
    undo(reopened);
  });
  expect(reopened.state.doc.toString()).toBe(markup);
});
