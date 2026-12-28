import { EditorView } from '@codemirror/view';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { expect, it } from 'vitest';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { local, main, notes, ok, pendingResponse, remote, request, serveFiles, topic } from './workspace-files-daemon';
import { click, first, menu, palette, panes, pick, scope, select } from './workspace-file-fixture';
import { mount } from './workspace-file-render';

const editor = () => EditorView.findFromDOM(screen.getByRole('textbox'))!;

function edit() {
  const view = editor();
  act(() => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: 'Draft' } }));
}

it('focuses the unsaved search result when the project root has a different spelling on disk', async () => {
  const { reads } = serveFiles();
  scope(undefined, 'p', '/alias');
  mount();
  click('workspace-picker-search-files');
  fireEvent.change(screen.getByTestId('file-picker-input'), { target: { value: 'a.ts' } });
  fireEvent.click(await screen.findByTestId('file-picker-row-src/a.ts'));
  await screen.findByText('MAIN');
  const id = first().active;
  edit();
  await pick(main);
  expect(first().tabs.map((tab) => tab.id)).toEqual([id]);
  expect(editor().state.doc.toString()).toBe('Draft');
  expect(reads).toEqual([main]);
});

it('opens an ordinary symlink outside the checkout read-only and reuses the target tab', async () => {
  const { aliases, disks } = serveFiles();
  const link = '/repo/shortcut.txt';
  const target = '/Reports/a\\b #%2F?+.txt';
  disks.get(local.baseUrl)!.set(target, 'External target');
  aliases.set(link, target);
  mount();
  await pick(link, 'empty');
  expect(first().tabs[0]?.path).toBe(target);
  expect(await screen.findByText('External target')).toBeVisible();
  expect(editor().state.readOnly).toBe(true);
  const id = first().active;
  await pick(target);
  expect(first().active).toBe(id);
});

it.each(['project search', 'command palette'])(
  'keeps literal POSIX names distinct in %s and on save',
  async (route) => {
    const { disks } = serveFiles();
    const disk = disks.get(local.baseUrl)!;
    const literal = '/repo/a\\b.txt';
    const nested = '/repo/a/b.txt';
    disk.set(literal, 'Literal');
    disk.set(nested, 'Nested');
    mount();
    await pick(nested, 'empty');
    await screen.findByText('Nested');
    edit();
    if (route === 'project search') {
      menu();
      fireEvent.click(screen.getByRole('menuitem', { name: 'Search project files…' }));
      fireEvent.change(screen.getByTestId('file-picker-input'), { target: { value: 'b.txt' } });
      fireEvent.click(await screen.findByTestId('file-picker-row-a\\b.txt'));
    } else {
      palette('b.txt');
      fireEvent.click(await screen.findByTestId('search-palette-file-row-a\\b.txt'));
    }
    expect(await screen.findByText('Literal')).toBeVisible();
    const id = first().active;
    await pick(literal);
    expect(first().active).toBe(id);
    expect(editor().state.doc.toString()).toBe('Literal');
    act(() => editor().dispatch({ changes: { from: 0, insert: 'Saved ' } }));
    fireEvent.keyDown(editor().contentDOM, { key: 's', ctrlKey: true });
    await waitFor(() => expect(disk.get(literal)).toBe('Saved Literal'));
    expect(disk.get(nested)).toBe('Nested');
    await pick(nested);
    expect(editor().state.doc.toString()).toBe('Draft');
    expect(first().tabs).toHaveLength(2);
  },
);

it('retries a deleted project file in place beside a same-named external file', async () => {
  const { disks } = serveFiles();
  const disk = disks.get(local.baseUrl)!;
  const external = '/repo-copy/src/a.ts';
  disk.set(external, 'External');
  scope(undefined, 'p', '/alias');
  mount();
  await pick(external, 'empty');
  expect(await screen.findByText('External')).toBeVisible();
  expect(editor().state.readOnly).toBe(true);
  const externalId = first().active;
  fireEvent.doubleClick(screen.getByTestId('workspace-tab-' + externalId));
  await select(main);
  disk.delete(main);
  await act(async () => click('directory-picker-confirm'));
  expect(await screen.findByText('· File not found')).toBeVisible();
  expect(await screen.findByText(/File not found .*src\/a\.ts/)).toBeVisible();
  const missingId = first().active;
  disk.set(main, 'Recovered');
  await pick(main);
  expect(await screen.findByText('Recovered')).toBeVisible();
  expect(first().active).toBe(missingId);
  expect(first().tabs.map((tab) => tab.id)).toEqual([externalId, missingId]);
  expect(editor().state.readOnly).toBe(false);
  await waitFor(() => expect(screen.queryByText(/File not found/)).toBeNull());
});

it('reports resolution failures without opening a tab and clears the error after a retry', async () => {
  serveFiles();
  mount();
  await select(main, 'empty');
  request.mockResolvedValueOnce(Response.json({ success: false, error: 'Cannot resolve' }));
  await act(async () => click('directory-picker-confirm'));
  expect(panes()).toEqual([]);
  expect(await screen.findByText('Cannot resolve ' + main)).toBeVisible();
  await pick(main, 'empty');
  expect(await screen.findByText('MAIN')).toBeVisible();
  await waitFor(() => expect(screen.queryByText('Cannot resolve ' + main)).toBeNull());
});

it.each(['daemon', 'worktree', 'new picker'])('ignores a late resolution after switching %s', async (change) => {
  serveFiles();
  const late = pendingResponse();
  mount();
  await select(main, 'empty');
  request.mockReturnValueOnce(late.promise);
  await act(async () => click('directory-picker-confirm'));
  expect(panes()).toEqual([]);
  if (change === 'daemon') {
    act(() => setActiveDaemon(remote));
    act(() => setActiveDaemon(local));
  } else if (change === 'worktree') {
    scope(topic);
    scope();
  } else {
    await pick(notes, 'empty');
    await screen.findByText('Local notes');
  }
  const response =
    change === 'worktree'
      ? Response.json({ success: false, error: 'Stale failure' })
      : ok({ contained: true, relative: 'src/a.ts', absolute: main });
  await act(async () => late.resolve(response));
  expect(screen.queryByText(/Stale failure/)).toBeNull();
  expect(panes().flatMap((pane) => pane.tabs.map((tab) => tab.path))).toEqual(change === 'new picker' ? [notes] : []);
});
