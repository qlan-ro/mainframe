import {
  links,
  getHomedir,
  identity,
  file,
  main,
  local,
  openPath,
  markup,
  other,
  save,
  fetchFile,
  pane,
  open,
  source,
  reload,
  native,
  show,
  loaded,
  editor,
  saveKey,
  setSaved,
  withoutProject,
} from './workspace-html-harness';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it } from 'vitest';
import { MarkdownBody } from '@/features/chat/parts/markdown-text';
import { SmartLink } from '@/features/chat/smart-actions/SmartLink';
import { SpotlightPalette } from '@/features/palette/SpotlightPalette';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { useActiveBasesStore } from '@/store/active-bases-store';
import { editorBufferKey, useEditorStore } from '@/store/editor';
import { useLayoutStore } from '@/store/layout';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { useRightColumn } from '@/store/right-column';
import { TooltipProvider } from '@/components/ui/tooltip';

it('loads only on first display and exposes just the saved file in the sandbox and local action', async () => {
  open();
  const { rerender } = render(show(false));
  expect(fetchFile).not.toHaveBeenCalled();
  rerender(show());
  expect(native()).toHaveAttribute('aria-disabled', 'true');
  expect(screen.getAllByRole('status')[0]).toBeVisible();
  const frame = await loaded(markup);
  expect(frame.getAttribute('sandbox')).toBe('');
  expect(frame).toHaveAttribute('referrerpolicy', 'no-referrer');
  expect(screen.queryByRole('status')).toBeNull();
  expect(screen.getByRole('group', { name: 'About this tab' })).toHaveTextContent('1 word');
  expect(screen.getByRole('button', { name: 'Capture' })).toHaveAccessibleDescription(/sealed off/);
  fireEvent.click(native());
  expect(openPath).toHaveBeenCalledWith('/repo/wt/' + file);
  const [url, init] = fetchFile.mock.calls[0]!;
  expect(url).toBe(local.baseUrl + '/api/workspace-html');
  expect(JSON.parse(String(init.body))).toEqual({ purpose: 'report', path: file, projectId: 'p', chatId: 'c' });
  open();
  expect(screen.getByTestId('html-preview-frame')).toBe(frame);
});

it.each([file, '/data/scratch/c/' + file])(
  'opens %s of a chat without a project, as a page and as source',
  async (path) => {
    withoutProject('c');
    open(path);
    render(show());
    await loaded(markup);
    source();
    await editor();
    const asked = fetchFile.mock.calls.map(([, init]) => JSON.parse(String(init.body))).filter((body) => !body.ticket);
    expect(asked).toEqual(['report', 'source'].map((purpose) => ({ purpose, path, chatId: 'c' })));
  },
);

it('says in words that it can’t find a page before the chat exists, and offers Retry', async () => {
  withoutProject();
  open();
  render(show());
  expect(await screen.findByRole('alert')).toHaveTextContent('Mainframe can’t tell where this page is.');
  expect(screen.getByTestId('html-retry')).toBeEnabled();
  expect(await screen.findByTestId('toast-description')).not.toHaveTextContent(/[{[]/);
  expect(fetchFile).not.toHaveBeenCalled();
});

it.each([
  { name: 'outside home with a shared path prefix', home: '/rep' },
  { name: 'without a known home', home: '' },
])('explains why a local preview $name cannot open in a browser', async ({ home }) => {
  getHomedir.mockResolvedValueOnce(home);
  open();
  render(show());
  await loaded(markup);
  expect(native()).toHaveAttribute('aria-disabled', 'true');
  await waitFor(() => expect(native()).toHaveAccessibleDescription(/home/i));
  fireEvent.click(native());
  expect(openPath).not.toHaveBeenCalled();
});

it('shows a native browser launch failure and keeps the preview available', async () => {
  openPath.mockRejectedValueOnce('No default browser');
  open();
  render(show());
  const frame = await loaded(markup);
  await waitFor(() => expect(native()).not.toHaveAttribute('aria-disabled'));
  fireEvent.click(native());
  expect(await screen.findByTestId('toast-description')).toHaveTextContent('No default browser');
  expect(frame).toBeVisible();
});

it('clears a failed reload, names the file, and retries in the same remote tab', async () => {
  setActiveDaemon({ ...local, kind: 'remote', id: 'remote', baseUrl: 'https://remote.test' });
  open();
  render(show());
  await loaded(markup);
  expect(native()).toHaveAttribute('aria-disabled', 'true');
  const id = pane().active;
  fetchFile.mockReturnValueOnce(Response.json({ success: false, error: 'Access denied' }, { status: 403 }));
  reload();
  expect(screen.queryByTestId('html-preview-frame')).toBeNull();
  expect(await screen.findByRole('alert')).toHaveTextContent('Access denied');
  expect(await screen.findByTestId('toast-description')).toHaveTextContent(file);
  setSaved('<p>Allowed</p>');
  open();
  await loaded('<p>Allowed</p>');
  expect(pane().active).toBe(id);
  expect(screen.queryByRole('alert')).toBeNull();
  await waitFor(() => expect(screen.queryByTestId('toast-description')).toBeNull());
});

it.each(['close', 'daemon', 'scope', 'reload'])('ignores a late response after %s', async (change) => {
  let resolve!: (response: Response) => void;
  const delayed = new Promise<Response>((done) => {
    resolve = done;
  });
  fetchFile.mockImplementationOnce(() => delayed);
  open();
  render(show());
  if (change === 'close') act(() => useLayoutStore.getState().closeRunTab(pane().id, pane().active!));
  if (change === 'daemon') setActiveDaemon({ ...local, id: 'next' });
  if (change === 'scope') act(() => useActiveBasesStore.setState({ scopeKey: 'p:/elsewhere' }));
  if (change === 'reload') {
    reload();
    await loaded(markup);
  }
  await act(async () => resolve(Response.json({ success: false, error: 'Old request' }, { status: 403 })));
  expect(screen.queryByText(/Old request/)).toBeNull();
  if (change === 'close' || change === 'reload') expect(fetchFile.mock.calls[0]![1].signal?.aborted).toBe(true);
});

it('opens one permanent preview from the tree, picker, reply path and Open file menu', async () => {
  useRightColumn.getState().show('files');
  render(
    <TooltipProvider>
      <SpotlightPalette />
      <MarkdownBody text={'/repo/wt/' + file} />
      {show()}
    </TooltipProvider>,
  );
  const row = await screen.findByTestId('file-tree-row-' + file);
  fireEvent.click(row);
  const frame = await loaded(markup);
  fireEvent.doubleClick(row);
  fireEvent.contextMenu(row);
  expect(screen.queryByText('Keep open')).toBeNull();
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
  act(() => emitSurfaceIntent({ type: 'open-file-picker' }));
  fireEvent.change(screen.getByTestId('file-picker-input'), { target: { value: 'rep' } });
  fireEvent.click(await screen.findByTestId('file-picker-row-' + file));
  const link = screen.getByTestId('chat-fileref-' + file);
  fireEvent.click(link);
  fireEvent.contextMenu(link);
  fireEvent.click(screen.getByRole('menuitem', { name: 'Open file' }));
  expect(screen.getByTestId('html-preview-frame')).toBe(frame);
  expect(pane().tabs).toMatchObject([{ kind: 'html', mode: 'permanent' }]);
  expect(screen.getByTestId('workspace-files-panel')).toBeVisible();
});

it('keeps unsaved source across reload, follows inline code positions, and reloads a save', async () => {
  open();
  render(
    <TooltipProvider>
      <MarkdownBody text={'`/repo/wt/' + file + ':4:3`'} />
      {show()}
    </TooltipProvider>,
  );
  await loaded(markup);
  source();
  const view = await editor();
  expect(view.state.doc.toString()).toBe(markup);
  fireEvent.click(screen.getByTestId('chat-fileref-' + file));
  expect(view.state.selection.main.head).toBe(markup.indexOf('Worktree'));
  act(() => emitSurfaceIntent({ type: 'open-file', path: file, line: 0 }));
  expect(view.state.selection.main.head).toBe(0);
  act(() => view.dispatch({ changes: { from: 0, insert: 'Draft' } }));
  open();
  reload();
  await loaded(markup);
  source();
  const draft = await editor();
  expect(draft.state.doc.toString()).toBe('Draft' + markup);
  await saveKey(draft);
  expect(save).toHaveBeenCalledExactlyOnceWith(4321, 'p', file, 'Draft' + markup, 'c');
  open();
  reload();
  await loaded('Draft' + markup);
  expect(pane().tabs).toHaveLength(1);
});

it('keeps the main checkout read-only on a line jump and reopen even with an old buffer', async () => {
  useEditorStore.getState().setBuffer(editorBufferKey(main, identity), 'stale draft', true);
  open(main);
  render(show());
  await loaded(other);
  act(() => emitSurfaceIntent({ type: 'open-file', path: main, line: 3, character: 2 }));
  const view = await editor();
  expect(view.state.selection.main.head).toBe(other.indexOf('Main'));
  expect(view.state.readOnly).toBe(true);
  await saveKey(view);
  open(main);
  source();
  const reopened = await editor();
  expect(reopened.state.doc.toString()).toBe(other);
  expect(reopened.state.readOnly).toBe(true);
  expect(screen.getByTestId('editor-tab-readonly')).toBeVisible();
  await saveKey(reopened);
  expect(save).not.toHaveBeenCalled();
});

it('uses the directly selected file for source and reload after its original link changes', async () => {
  const link = 'latest.html';
  links.set(link, file);
  open(link);
  render(show());
  await loaded(markup);
  const preview = pane().active;
  links.set(link, main);
  open(file);
  await waitFor(() => expect(pane().active).toBe(preview));
  await loaded(markup);
  source();
  expect((await editor()).state.doc.toString()).toBe(markup);
  open(file);
  expect(pane().tabs).toMatchObject([{ id: preview, kind: 'html', title: file, path: file }]);
  setSaved('<p>Updated</p>');
  reload();
  expect(await loaded('<p>Updated</p>')).toBeVisible();
});

it('opens a valid target independently after its symlink preview fails to reload', async () => {
  open('shortcut.html');
  render(show());
  await loaded(markup);
  fetchFile.mockReturnValueOnce(Response.json({ success: false, error: 'Link removed' }, { status: 404 }));
  reload();
  expect(await screen.findByRole('alert')).toHaveTextContent('Link removed');
  setSaved('<p>Current</p>');
  open();
  const frame = await loaded('<p>Current</p>');
  expect(frame).toBeVisible();
  expect(pane().tabs.map((tab) => tab.path)).toEqual(['shortcut.html', file]);
});

it('shows the path of a linked file on focus without reading the file', async () => {
  render(<SmartLink href={main}>Report</SmartLink>);
  fireEvent.focus(screen.getByRole('link'));
  await waitFor(() => expect(screen.getByRole('tooltip')).toHaveTextContent(main));
  expect(fetchFile).not.toHaveBeenCalled();
});

it('keeps saved styles and inline formatting inside the desktop sandbox', async () => {
  const boot = document.createElement('style');
  boot.nonce = 'desktop-style';
  document.head.append(boot);
  try {
    setSaved(
      '<!doctype html><html><head></head><style>p{color:red}</style><body><p style="color:green">Report</p></body></html>',
    );
    open();
    render(show());
    const frame = await screen.findByTestId('html-preview-frame');
    expect(frame.getAttribute('sandbox')).toBe('');
    const preview = new DOMParser().parseFromString(frame.getAttribute('srcdoc')!, 'text/html');
    const sheets = Array.from(preview.querySelectorAll('style'));
    expect(sheets.map((sheet) => sheet.nonce)).toEqual([boot.nonce, boot.nonce]);
    expect(sheets[0]?.textContent).toContain('p{color:red}');
    const [selector, declarations] = sheets[1]!.textContent!.split('{');
    expect(preview.querySelector(selector!)).toBe(preview.querySelector('p'));
    expect(declarations).toContain('color:green');
  } finally {
    boot.remove();
  }
});
