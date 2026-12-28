import {
  local,
  remote,
  request,
  pendingResponse,
  serveFiles,
  folder,
  ok,
  listing,
  main,
  tree,
  topic,
  notes,
  image,
} from './workspace-files-daemon';
import { EditorView } from '@codemirror/view';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { expect, it } from 'vitest';
import { panes, first, row, click, menu, scope, palette, select, pick, splitWorkspace } from './workspace-file-fixture';
import { mount } from './workspace-file-render';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { useActiveBasesStore } from '@/store/active-bases-store';
import { useEditorStore } from '@/store/editor';
import { useLayoutStore } from '@/store/layout';
import { useWorkspaceFilesPanel } from '@/store/workspace-files-panel';

it('hides browsing in a No project chat', () => {
  useActiveBasesStore.getState().setActiveBases({}, null);
  mount();
  expect(screen.queryByText('Open file…')).toBeNull();
  act(() => useLayoutStore.getState().addRunTab({ kind: 'url', id: 'page', title: 'URL' }));
  menu();
  expect(screen.queryByText('Open file…')).toBeNull();
  fireEvent.keyDown(document, { key: 'Escape' });
  palette('>open file');
  expect(screen.getByTestId('search-palette-empty')).toBeVisible();
  expect(request).not.toHaveBeenCalled();
});

it.each(['listing', 'error'])('discards a late child %s after reopening the folder on another daemon', async (kind) => {
  const late = pendingResponse();
  const root = () => ok({ entries: [folder] });
  request
    .mockResolvedValueOnce(root())
    .mockReturnValueOnce(late.promise)
    .mockResolvedValueOnce(root())
    .mockResolvedValueOnce(ok(listing('/Reports/new.txt')));
  mount();
  click('workspace-picker-open-file');
  fireEvent.click(await row(folder.path));
  act(() => setActiveDaemon(remote));
  expect(screen.queryByRole('dialog')).toBeNull();
  scope();
  click('workspace-picker-open-file');
  fireEvent.click(await row(folder.path));
  expect(await row('/Reports/new.txt')).toBeVisible();
  const stale =
    kind === 'listing' ? ok(listing('/Reports/old.txt')) : Response.json({ success: false, error: 'Denied' });
  await act(async () => late.resolve(stale));
  expect(screen.queryByTestId('directory-picker-load-error-' + folder.path)).toBeNull();
  expect(screen.queryByText('old.txt')).toBeNull();
  expect(screen.getByText('new.txt')).toBeVisible();
  expect(panes()).toEqual([]);
});

it.each([
  { root: topic, pinned: tree, other: main, firstText: 'TREE', otherText: 'MAIN', readOnly: true },
  { root: undefined, pinned: main, other: tree, firstText: 'MAIN', otherText: 'TREE', readOnly: false },
])(
  'keeps main and nested checkout copies distinct when search pins $pinned',
  async ({ root, pinned, other, firstText, otherText, readOnly }) => {
    const { reads } = serveFiles();
    scope(root);
    useWorkspaceFilesPanel.getState().setOpen(true);
    mount();
    click('workspace-picker-search-files');
    fireEvent.change(screen.getByTestId('file-picker-input'), { target: { value: 'a.ts' } });
    fireEvent.click(await screen.findByTestId('file-picker-row-src/a.ts'));
    expect(await screen.findByText(firstText)).toBeVisible();
    const id = first().active!;
    fireEvent.doubleClick(screen.getByTestId('workspace-tab-' + id));
    splitWorkspace();
    await pick(other);
    expect(await screen.findByText(otherText)).toBeVisible();
    expect(!!screen.queryByTestId('editor-tab-readonly')).toBe(readOnly);
    const preview = first().active;
    expect(preview).not.toBe(id);
    expect(first().tabs[1]).toMatchObject({ mode: 'preview', path: readOnly ? main : '.worktrees/topic/src/a.ts' });
    await pick(pinned);
    click('workspace-tab-shell');
    await pick(other, 'palette');
    await pick(pinned, 'palette');
    expect(panes().map((p) => p.active)).toEqual([preview, id]);
    expect(panes().flatMap((p) => p.tabs.map((t) => t.id))).toEqual(['shell', preview, id]);
    expect(await screen.findByText(otherText)).toBeVisible();
    expect(reads).toEqual([pinned, other, other]);
    expect(screen.getByTestId('workspace-files-open')).toHaveAttribute('aria-pressed', 'true');
  },
);

it.each([
  [local, '/Desktop.txt', 'Local notes', 'YWJj', remote],
  [remote, '/Server.txt', 'Remote notes', 'ZGVm', local],
] as const)('uses the %s daemon for browsing, viewing and saving', async (target, home, text, bytes, other) => {
  setActiveDaemon(target);
  scope();
  const { disks } = serveFiles();
  mount();
  await select(notes, 'empty');
  expect(await row(home)).toBeVisible();
  expect(request).toHaveBeenCalledTimes(1);
  await act(async () => click('directory-picker-confirm'));
  expect(await screen.findByText(text)).toBeVisible();
  const editor = () => EditorView.findFromDOM(screen.getByRole('textbox'))!;
  expect(editor().state.readOnly).toBe(true);
  fireEvent.keyDown(editor().contentDOM, { key: 's', ctrlKey: true });
  expect(request.mock.calls.some(([, init]) => init?.method === 'PUT')).toBe(false);
  await pick(image, 'palette');
  expect((await screen.findByTestId('viewer-image')).querySelector('img')).toHaveAttribute(
    'src',
    'data:image/png;base64,' + bytes,
  );
  await pick(main);
  await screen.findByText('MAIN');
  const id = first().active;
  const view = editor();
  expect(view.state.readOnly).toBe(false);
  act(() => view.dispatch({ changes: { from: 0, to: 4, insert: 'Draft' } }));
  menu();
  fireEvent.click(screen.getByRole('menuitem', { name: 'Search project files…' }));
  fireEvent.change(screen.getByTestId('file-picker-input'), { target: { value: 'a.ts' } });
  fireEvent.click(await screen.findByTestId('file-picker-row-src/a.ts'));
  await pick(main);
  expect(first().tabs.map((t) => t.id)).toEqual([id]);
  expect(editor().state.doc.toString()).toBe('Draft');
  fireEvent.keyDown(editor().contentDOM, { key: 's', ctrlKey: true });
  await waitFor(() => expect(disks.get(target.baseUrl)?.get(main)).toBe('Draft'));
  expect(disks.get(other.baseUrl)?.get(main)).toBe('MAIN');
});

it.each(['Access denied', 'File not found'])('shows %s for the chosen file and retries in place', async (reason) => {
  const { denied, disks } = serveFiles();
  const disk = disks.get(local.baseUrl)!;
  mount();
  click('workspace-picker-open-file');
  const input = screen.getByLabelText('Folder path');
  fireEvent.change(input, { target: { value: '/private' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(await screen.findByTestId('directory-picker-error')).toHaveTextContent('/private');
  fireEvent.change(input, { target: { value: '~' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  await waitFor(() => expect(screen.queryByTestId('directory-picker-loading')).toBeNull());
  fireEvent.click(await row(notes));
  if (reason === 'Access denied') denied.add(notes);
  else disk.delete(notes);
  await act(async () => click('directory-picker-confirm'));
  expect(await screen.findByText('· ' + reason)).toBeVisible();
  expect(await screen.findByText(reason + ' ' + notes)).toBeVisible();
  const id = first().active;
  denied.clear();
  disk.set(notes, 'Recovered');
  await pick(notes);
  expect(await screen.findByText('Recovered')).toBeVisible();
  expect(first().active).toBe(id);
  await waitFor(() => expect(screen.queryByText(reason + ' ' + notes)).toBeNull());
});

it.each(['project', 'worktree'])('dismisses on a %s change during the home listing', async (change) => {
  const late = pendingResponse();
  request.mockReturnValueOnce(late.promise);
  mount();
  click('workspace-picker-open-file');
  expect(screen.getByTestId('directory-picker-loading')).toBeVisible();
  if (change === 'project') scope(undefined, 'other');
  else scope(topic);
  expect(screen.queryByRole('dialog')).toBeNull();
  await act(async () => late.resolve(ok(listing(notes))));
  expect(screen.queryByText('notes.txt')).toBeNull();
  expect(panes()).toEqual([]);
});

it.each(['hidden', 'empty', 'split'])('keeps the %s workspace intact on Cancel and Escape', async (state) => {
  const { reads } = serveFiles();
  if (state !== 'hidden') useLayoutStore.getState().toggleSurface('workspace');
  mount();
  if (state === 'split') {
    await pick(main, 'empty');
    await screen.findByText('MAIN');
    const view = EditorView.findFromDOM(screen.getByRole('textbox'))!;
    act(() => view.dispatch({ changes: { from: 0, insert: 'Draft' } }));
    splitWorkspace();
  }
  const { layout, run } = useLayoutStore.getState();
  const buffers = new Map(useEditorStore.getState().buffers);
  reads.length = 0;
  for (const dismiss of ['cancel', 'escape']) {
    await select(notes, state === 'hidden' ? 'palette' : state === 'empty' ? 'empty' : 'menu');
    if (dismiss === 'cancel') click('directory-picker-cancel');
    else fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(useLayoutStore.getState()).toMatchObject({ layout, run });
    expect(useEditorStore.getState().buffers).toEqual(buffers);
    expect(reads).toEqual([]);
  }
});
