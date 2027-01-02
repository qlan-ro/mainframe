import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { FileTreeEntry } from '@/lib/api/files';
import { resetHostForTesting, setHostForTesting } from '@/lib/host';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { useActiveBasesStore } from '@/store/active-bases-store';
import { useFileTreeMemory } from '@/store/file-tree-memory';
import { useFilesStore } from '@/store/files';
import { useLayoutStore } from '@/store/layout';
import type { RunTab } from '@/store/run-pane';
import { announceTreeChange } from '@/features/review/use-tree-signals';
import { FileTree } from '../FileTree';

const { getFileTree, emit, copy, reveal, daemon } = vi.hoisted(() => ({
  getFileTree: vi.fn(),
  emit: vi.fn(),
  copy: vi.fn(),
  reveal: vi.fn(),
  daemon: { local: true },
}));
vi.mock('@/lib/api/files', () => ({
  getFileTree,
  searchFiles: async (...[, , , , { path: folder = '' } = {}]: [number, string, string, string?, { path?: string }?]) =>
    ['docs/index.ts', 'src/index.ts']
      .filter((path) => path.startsWith(folder))
      .map((path) => ({ name: 'index.ts', path })),
  searchContent: async () => [],
}));
vi.mock('@/store/surface-intents', () => ({ emitSurfaceIntent: emit }));
vi.mock('@/lib/editor/copy-reference', () => ({ writeToClipboard: copy }));
vi.mock('@/lib/daemon/use-daemon-is-local', () => ({ useDaemonIsLocal: () => daemon.local }));

const entry = (type: FileTreeEntry['type'], path: string) => ({ name: path.split('/').pop()!, path, type });
const dir = (path: string) => entry('directory', path);
const file = (path: string) => entry('file', path);
const PREVIEW = { type: 'open-file', resolved: true, mode: 'preview', path: 'src/a.ts' };
const PERMANENT = { ...PREVIEW, mode: 'permanent' };

const row = (path: string) => screen.findByTestId(`file-tree-row-${path}`);
const rows = () => screen.queryAllByTestId(/^file-tree-row-/).map((item) => item.textContent);
const item = (name: string) => screen.queryByTestId(`file-tree-${name}`);

function show(listings: Record<string, FileTreeEntry[]> = { '.': [file('src/a.ts'), dir('src')] }) {
  getFileTree.mockImplementation(async (_port, _project, path: string) => listings[path] ?? []);
  render(<FileTree port={1} projectId="p1" draftFolder={undefined} />);
}

beforeEach(() => {
  vi.clearAllMocks();
  daemon.local = true;
  const host = new FakeHostBridge();
  host.fs.showItemInFolder = reveal;
  setHostForTesting(host);
  useActiveBasesStore.setState({ bases: { worktreePath: '/wt' }, scopeKey: 'p1:/wt' });
  useFileTreeMemory.setState({ choices: {}, roots: [] });
  useLayoutStore.setState({ run: null });
});

afterEach(() => {
  resetHostForTesting();
  vi.restoreAllMocks();
});

it('lists folders before files and loads a folder when it is first expanded', async () => {
  show({ '.': [file('README.md'), dir('src'), dir('lib')], src: [file('src/a.ts')] });
  fireEvent.click(await row('src'));
  await row('src/a.ts');
  expect(rows()).toEqual(['lib', 'src', 'a.ts', 'README.md']);
  expect(getFileTree.mock.calls).toEqual([
    [1, 'p1', '.', undefined],
    [1, 'p1', 'src', undefined],
  ]);
});

it.each<[string, string, object[], (target: HTMLElement) => void]>([
  ['click', 'Linux', [PREVIEW], (target) => fireEvent.click(target)],
  ['Ctrl-click', 'Linux', [PERMANENT], (target) => fireEvent.click(target, { ctrlKey: true })],
  ['⌘-click', 'Linux', [PREVIEW], (target) => fireEvent.click(target, { metaKey: true })],
  ['click', 'MacIntel', [PREVIEW], (target) => fireEvent.click(target)],
  ['Ctrl-click', 'MacIntel', [PREVIEW], (target) => fireEvent.click(target, { ctrlKey: true })],
  ['⌘-click', 'MacIntel', [PERMANENT], (target) => fireEvent.click(target, { metaKey: true })],
  ['double-click', 'Linux', [PERMANENT], (target) => fireEvent.doubleClick(target)],
  ['middle-button release', 'Linux', [PERMANENT], (target) => fireEvent.mouseUp(target, { button: 1 })],
  ['left-button release', 'Linux', [], (target) => fireEvent.mouseUp(target, { button: 0 })],
])('a %s on a file (%s) emits %j', async (_gesture, platform, intents, gesture) => {
  vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform);
  show();
  gesture(await row('src/a.ts'));
  expect(emit.mock.calls.flat()).toEqual(intents);
});

it.each([
  ['src/a.ts', 'keep-open-src/a.ts', emit, PERMANENT],
  ['src/a.ts', 'copy-path', copy, '/wt/src/a.ts'],
  ['src/a.ts', 'copy-relative-path', copy, 'src/a.ts'],
  ['src', 'reveal', reveal, '/wt/src'],
])('on the %s row, the menu item %s does its job', async (path, name, action, argument) => {
  show();
  fireEvent.contextMenu(await row(path));
  fireEvent.click(item(name)!);
  expect(action).toHaveBeenCalledExactlyOnceWith(argument);
});

it('a folder never offers Keep open, and a remote daemon disables Reveal in Finder', async () => {
  daemon.local = false;
  show();
  fireEvent.contextMenu(await row('src'));
  expect(item('keep-open-src')).toBeNull();
  expect(item('reveal')).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(item('reveal')!);
  expect(reveal).not.toHaveBeenCalled();
});

it.each<[string, boolean, Partial<RunTab>]>([
  ['a preview tab', true, { mode: 'preview' }],
  ['a permanent tab', false, { mode: 'permanent' }],
  ['a tab restored without a mode', false, {}],
  ['a permanent tab of another scope', true, { mode: 'permanent', scopeKey: 'p1:/other' }],
  ['a permanent diff tab', true, { mode: 'permanent', kind: 'diff' }],
])('for a file open in %s, offers Keep open: %s', async (_name, offered, tab) => {
  const open: RunTab = { id: 't1', kind: 'code', title: 'a.ts', path: 'src/a.ts', scopeKey: 'p1:/wt', ...tab };
  useLayoutStore.setState({ run: { dir: 'v', flex: [1], panes: [{ id: 'pane', active: null, tabs: [open] }] } });
  show();
  fireEvent.contextMenu(await row('src/a.ts'));
  expect(item('copy-path')).toBeInTheDocument();
  expect(item('keep-open-src/a.ts') !== null).toBe(offered);
});

it('reveals a target through collapsed folders, lets the user collapse them again, and follows a second target', async () => {
  const scroll = vi.spyOn(Element.prototype, 'scrollIntoView');
  useFilesStore.getState().setRevealTarget('lib/sub/deep.ts');
  show({
    '.': [dir('lib'), dir('src')],
    lib: [dir('lib/sub')],
    'lib/sub': [file('lib/sub/deep.ts')],
    src: [file('src/b.ts')],
  });
  const deep = await row('lib/sub/deep.ts');
  expect(deep).toHaveAttribute('data-highlighted', 'true');
  await waitFor(() => expect(scroll.mock.contexts).toEqual([deep]));
  expect(useFilesStore.getState().revealTarget).toBeNull();

  await act(async () => fireEvent.click(screen.getByTestId('file-tree-row-lib')));
  expect(rows()).toEqual(['lib', 'src']);

  act(() => useFilesStore.getState().setRevealTarget('src/b.ts'));
  const second = await row('src/b.ts');
  expect(second).toHaveAttribute('data-highlighted', 'true');
  await waitFor(() => expect(scroll.mock.contexts).toEqual([deep, second]));
  expect(useFilesStore.getState().revealTarget).toBeNull();
});

it('unfolds to the open file and follows the next one, without leaving Changed', async () => {
  const scroll = vi.spyOn(Element.prototype, 'scrollIntoView');
  const openTab = (path: string) => {
    const tab: RunTab = { id: path, kind: 'code', title: path, path, scopeKey: 'p1:/wt' };
    useLayoutStore.setState({ run: { dir: 'v', flex: [1], panes: [{ id: 'pane', active: path, tabs: [tab] }] } });
  };
  openTab('lib/a.ts');
  getFileTree.mockImplementation(async (_port, _project, path: string) =>
    path === '.' ? [dir('lib'), dir('src')] : [file(`${path}/a.ts`), file(`${path}/b.ts`)],
  );
  render(
    <FileTree port={1} projectId="p1" draftFolder={undefined} changes={[{ path: 'lib/a.ts', status: 'modified' }]} />,
  );
  expect(await row('lib/a.ts')).toHaveAttribute('aria-current', 'true');
  expect(screen.getByTestId('files-changes')).toBeVisible();
  expect(scroll).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('files-all'));
  await waitFor(() => expect(scroll.mock.contexts).toEqual([screen.getByTestId('file-tree-row-lib/a.ts')]));

  act(() => openTab('src/b.ts'));
  expect(await row('src/b.ts')).toHaveAttribute('aria-current', 'true');
  await waitFor(() => expect(scroll.mock.contexts).toContain(item('row-src/b.ts')));
  fireEvent.click(await row('src'));
  expect(item('row-src/b.ts')).toBeNull();
});

it('shows what was added and drops what was deleted in open folders, without a refresh', async () => {
  const listings = { '.': [dir('src')], src: [file('src/old.ts')] };
  show(listings);
  fireEvent.click(await row('src'));
  await row('src/old.ts');
  listings.src = [file('src/new.ts')];
  await act(async () => announceTreeChange());
  expect(rows()).toEqual(['src', 'new.ts']);
});

it('limits its own search field to a folder picked with the right-click menu', async () => {
  show();
  fireEvent.contextMenu(await row('src'));
  fireEvent.click(item('find-in-folder')!);
  const search = await screen.findByRole('searchbox', { name: 'Search names and text in src' });
  await waitFor(() => expect(search).toHaveFocus());
  fireEvent.change(search, { target: { value: 'index' } });
  await screen.findByTestId('files-match-src/index.ts');
  expect(screen.queryByTestId('files-match-docs/index.ts')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Search everywhere' }));
  expect(await screen.findByTestId('files-match-docs/index.ts')).toBeVisible();
});

it('keeps All files, once picked, for when the panel comes back', async () => {
  getFileTree.mockResolvedValue([file('a.ts')]);
  const tree = (chatId: string) => (
    <FileTree
      port={1}
      projectId="p1"
      chatId={chatId}
      draftFolder={undefined}
      changes={[{ path: 'a.ts', status: 'modified', additions: 8, deletions: 1 }]}
    />
  );
  const first = render(tree('one'));
  fireEvent.click(screen.getByTestId('files-all'));
  first.unmount();
  const again = render(tree('one'));
  expect(await row('a.ts')).toBeVisible();
  expect(screen.queryByTestId('files-changes')).toBeNull();
  again.unmount();
  render(tree('two'));
  expect(screen.getByTestId('files-changes')).toBeVisible();
});

it('uses Escape up only while it has a search to clear', async () => {
  getFileTree.mockResolvedValue([]);
  render(<FileTree port={1} projectId="p1" draftFolder={undefined} />);
  const search = screen.getByRole('searchbox');
  fireEvent.change(search, { target: { value: 'index' } });
  expect(fireEvent.keyDown(search, { key: 'Escape' })).toBe(false);
  expect(search).toHaveValue('');
  expect(fireEvent.keyDown(search, { key: 'Escape' })).toBe(true);
});

it('opens a changed file as a diff and a search match as a file', async () => {
  getFileTree.mockResolvedValue([file('a.ts')]);
  render(
    <FileTree
      port={1}
      projectId="p1"
      draftFolder={undefined}
      changes={[{ path: 'a.ts', status: 'modified', additions: 8, deletions: 1 }]}
    />,
  );
  const change = screen.getByTestId('files-change-a.ts');
  expect(change).toHaveTextContent('+8−1');
  expect(screen.getByTestId('files-changes')).toHaveTextContent(/^wt/);
  fireEvent.click(change);
  expect(emit).toHaveBeenLastCalledWith({ type: 'open-diff', path: 'a.ts' });
  fireEvent.click(screen.getByTestId('files-all'));
  expect(await row('a.ts')).toHaveTextContent('a.tsM');
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'index' } });
  fireEvent.click(await screen.findByTestId('files-match-docs/index.ts'));
  expect(emit).toHaveBeenLastCalledWith({ type: 'open-file', path: 'docs/index.ts', resolved: true });
});

it('opens and closes a chain of single folders in one row', async () => {
  show({ '.': [dir('pkg')], pkg: [dir('pkg/src')], 'pkg/src': [file('pkg/src/main.ts')] });
  fireEvent.click(await row('pkg'));
  await row('pkg/src/main.ts');
  expect(rows()).toEqual(['pkg/src', 'main.ts']);
  fireEvent.click(await row('pkg'));
  expect(rows()).toEqual(['pkg']);
});

it('draws only nearby entries in an expanded folder and can reveal a distant file', async () => {
  const entries = Array.from({ length: 400 }, (_, i) => file('src/item-' + i));
  show({ '.': [dir('src')], src: entries });
  fireEvent.click(await row('src'));
  await row('src/item-0');
  expect(rows().length).toBeLessThan(150);
  act(() => useFilesStore.setState({ revealTarget: 'src/item-399' }));
  await row('src/item-399');
});

it('reports why Finder could not reveal an item', async () => {
  const { Toaster } = await import('@/components/ui/sonner');
  render(<Toaster />);
  reveal.mockRejectedValueOnce('Folder unavailable');
  show();
  fireEvent.contextMenu(await row('src'));
  fireEvent.click(item('reveal')!);
  expect(await screen.findByText('Folder unavailable')).toBeInTheDocument();
});

it('skips children that resolve back outside the folder path', async () => {
  show({ '.': [dir('src')], src: [dir('lib'), file('src/a.ts')] });
  fireEvent.click(await row('src'));
  await row('src/a.ts');
  expect(rows()).toEqual(['src', 'a.ts']);
});
