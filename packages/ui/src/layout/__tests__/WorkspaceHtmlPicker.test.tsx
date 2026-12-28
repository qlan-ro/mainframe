import {
  denied,
  editor,
  fetchFile,
  file,
  identity,
  links,
  literal,
  loaded,
  local,
  main,
  markup,
  native,
  open,
  openPath,
  pane,
  reload,
  save,
  saveKey,
  show,
  source,
} from './workspace-html-harness';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { DirectoryPickerModal } from '@/features/files/DirectoryPickerModal';
import { useActiveBasesStore } from '@/store/active-bases-store';
import { emitSurfaceIntent } from '@/store/surface-intents';

const basePath = identity.worktreePath;

async function pick(path: string, absolute: string) {
  useActiveBasesStore.setState({ tree: { ...identity, draftFolder: undefined, port: 4321, daemonId: local.id } });
  const entry = { name: path.split('/').pop(), type: 'file', path };
  const contained = absolute.startsWith(basePath + '/');
  const relative = contained ? absolute.slice(basePath.length + 1) : '../' + absolute.split('/').pop();
  const location = { absolute, basePath, relative, baseKind: 'worktree', contained };
  fetchFile.mockReturnValueOnce(Response.json({ success: true, data: { entries: [entry] } }));
  fetchFile.mockReturnValueOnce(Response.json({ success: true, data: location }));
  render(
    <TooltipProvider>
      <DirectoryPickerModal />
      {show()}
    </TooltipProvider>,
  );
  fireEvent.click(screen.getByTestId('workspace-picker-open-file'));
  fireEvent.click(await screen.findByTestId('directory-picker-row-' + path));
  fireEvent.click(screen.getByTestId('directory-picker-confirm'));
}

it.each([
  { name: 'escaping symlink', selected: '/repo/wt/escape.html', target: main, path: 'escape.html' },
  { name: 'blocked external alias', selected: '/repo/.gnupg/alias.HTM', target: main, path: '/repo/.gnupg/alias.HTM' },
  {
    name: 'symlink before a parent segment',
    selected: '/repo/wt/link/../report.html',
    target: main,
    path: '/repo/wt/link/../report.html',
  },
  { name: 'non-HTML destination', selected: '/repo/wt/text.html', target: '/repo/wt/text.txt', path: 'text.html' },
])('checks the selected $name for both preview and source', async ({ selected, target, path }) => {
  denied.add(path);
  await pick(selected, target);
  expect(await screen.findByRole('alert')).toHaveTextContent('Access denied');
  expect(screen.queryByTestId('html-preview-frame')).toBeNull();
  expect(native()).toHaveAttribute('aria-disabled', 'true');
  source();
  await waitFor(() => expect(screen.getByTestId('editor-tab')).toHaveTextContent('Access denied'), { timeout: 5000 });
  expect(screen.queryByTestId('editor-code')).toBeNull();
  expect(fetchFile.mock.calls.slice(2).map(([url, init]) => [url, JSON.parse(String(init.body))])).toEqual(
    ['report', 'source'].map((purpose) => [
      local.baseUrl + '/api/workspace-html',
      { purpose, path, projectId: 'p', chatId: 'c' },
    ]),
  );
});

it('refuses a non-HTML picker name that points to HTML without opening the destination', async () => {
  const selected = '/repo/.gnupg/alias.txt';
  await pick(selected, main);
  expect(await screen.findByTestId('toast-description')).toHaveTextContent(selected);
  expect(screen.getByTestId('workspace-picker-open-file')).toBeVisible();
  expect(fetchFile.mock.calls).toHaveLength(2);
});

it('keeps an allowed alias for reload and source and reuses the authorized target tab', async () => {
  const alias = 'latest.HTM';
  links.set(alias, file);
  await pick(basePath + '/' + alias, basePath + '/' + file);
  await loaded(markup);
  const id = pane().active;
  expect(screen.getByRole('textbox', { name: 'Document location' })).toHaveValue(alias);
  denied.add(alias);
  reload();
  expect(await screen.findByRole('alert')).toHaveTextContent('Access denied');
  denied.clear();
  reload();
  await loaded(markup);
  source();
  expect((await editor()).state.doc.toString()).toBe(markup);
  expect(pane().tabs.map((tab) => tab.path)).toEqual([alias, alias]);
  open(file);
  await waitFor(() => expect(pane().active).toBe(id));
  await loaded(markup);
  expect(pane().tabs).toHaveLength(2);
});

it('keeps a literal picker name through preview, native open, source, reveal and line links', async () => {
  const absolute = basePath + '/' + literal;
  await pick(absolute, absolute);
  const frame = await loaded(markup);
  open('file:///repo/wt/quota%5Cdaily%20%23%252F%3F%2B.htm');
  expect(screen.getByTestId('html-preview-frame')).toBe(frame);
  expect(pane().tabs).toHaveLength(1);
  expect(screen.getByRole('textbox', { name: 'Document location' })).toHaveValue(literal);
  fireEvent.click(native());
  expect(openPath).toHaveBeenCalledWith(absolute);
  source();
  const view = await editor();
  expect(pane().tabs.map((tab) => tab.path)).toEqual([literal, literal]);
  fireEvent.keyDown(screen.getByTestId('viewer-menu'), { key: 'Enter' });
  fireEvent.click(await screen.findByTestId('viewer-shell-reveal'));
  const row = await screen.findByTestId('file-tree-row-' + literal);
  await waitFor(() => expect(row).toHaveAttribute('data-highlighted', 'true'));
  act(() => emitSurfaceIntent({ type: 'open-file', path: literal, resolved: true, line: 3, character: 2 }));
  expect(view.state.selection.main.head).toBe(markup.indexOf('Worktree'));
  await saveKey(view);
  expect(save).toHaveBeenCalledExactlyOnceWith(4321, 'p', literal, markup, 'c');
  fireEvent.click(row);
  expect(pane().tabs).toHaveLength(2);
  expect(screen.getByRole('textbox', { name: 'Document location' })).toHaveValue(literal);
});
