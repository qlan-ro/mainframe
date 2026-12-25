import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import type { FileTreeEntry } from '@/lib/api/files';
import { daemonScopedKey } from '@/lib/daemon/daemon-scoped-storage';
import { useActiveBasesStore } from '@/store/active-bases-store';
import { useFileTreeMemory } from '@/store/file-tree-memory';
import { FileTree } from '../FileTree';
import { FileTreeMemoryRoot, useFolderExpansion } from '../use-file-tree-memory';

const getFileTree = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/files', () => ({ getFileTree }));
vi.mock('@/lib/daemon/use-daemon-is-local', () => ({ useDaemonIsLocal: () => true }));

const KEY = 'mf:file-tree-memory';
const src: FileTreeEntry = { name: 'src', path: 'src', type: 'directory' };
const file = (path: string): FileTreeEntry => ({ name: path.split('/').pop()!, path, type: 'file' });
const row = (path: string) => screen.findByTestId(`file-tree-row-${path}`);
const viewport = () => screen.getByTestId('sidebar-scroll');
const scrollTo = (scrollTop: number) => fireEvent.scroll(viewport(), { target: { scrollTop } });
const tree = (chatId: string) => <FileTree port={1} projectId="p1" chatId={chatId} draftFolder={undefined} />;
let contentHeight: number;

function activate(worktreePath: string, chatId: string) {
  const scope = { daemonId: 'local', projectId: 'p1', chatId, draftFolder: undefined, port: 1 };
  act(() => useActiveBasesStore.getState().setActiveBases({ worktreePath }, chatId, scope));
}

beforeEach(() => {
  contentHeight = 400;
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(200);
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(() => contentHeight);
  getFileTree
    .mockReset()
    .mockImplementation(async (_port, _project, path, chatId) => (path === '.' ? [src] : [file(`src/${chatId}.ts`)]));
  useFileTreeMemory.setState({ roots: [] });
});

afterEach(() => vi.restoreAllMocks());

it('keeps expansion and scroll per session root until Collapse all or a listing without the folder', async () => {
  activate('/work/a', 'a');
  const view = render(tree('a'));
  fireEvent.click(await row('src'));
  await row('src/a.ts');
  scrollTo(20);
  scrollTo(80);
  activate('/work/b', 'b');
  view.rerender(tree('b'));
  expect(await row('src')).toHaveAttribute('aria-expanded', 'false');
  activate('/work/a', 'c');
  view.rerender(tree('c'));
  await row('src/c.ts');
  expect(viewport().scrollTop).toBe(80);

  fireEvent.contextMenu(screen.getByTestId('file-tree-root'));
  fireEvent.click(await screen.findByTestId('file-tree-collapse-all'));
  expect(await row('src')).toHaveAttribute('aria-expanded', 'false');
  expect(viewport().scrollTop).toBe(0);
  expect(useFileTreeMemory.getState().roots).toEqual([]);

  fireEvent.click(await row('src'));
  await row('src/c.ts');
  getFileTree.mockResolvedValueOnce([file('README.md')]);
  fireEvent.contextMenu(screen.getByTestId('file-tree-root'));
  fireEvent.click(screen.getByTestId('file-tree-refresh'));
  await row('README.md');
  expect(useFileTreeMemory.getState().roots[0]?.[1].expanded).toEqual([]);
});

it('batches scroll writes, saves the last one on pagehide and restores it after a reload', async () => {
  activate('/work/a', 'a');
  const view = render(tree('a'));
  fireEvent.click(await row('src'));
  await row('src/a.ts');
  const beforeScroll = localStorage.getItem(KEY);
  scrollTo(80);
  expect(localStorage.getItem(KEY)).toBe(beforeScroll);
  fireEvent(window, new Event('pagehide'));
  const saved = localStorage.getItem(KEY)!;
  view.unmount();

  useFileTreeMemory.setState({ roots: [] });
  localStorage.setItem(KEY, saved);
  await useFileTreeMemory.persist.rehydrate();
  render(tree('a'));
  await row('src/a.ts');
  expect(viewport().scrollTop).toBe(80);
});

it.each([
  [240, 40],
  [400, 80],
])('waits for a slow listing of height %i, then restores the scroll once, to %i', async (height, restored) => {
  contentHeight = 200;
  let list!: (entries: FileTreeEntry[]) => void;
  getFileTree.mockResolvedValueOnce([src]).mockReturnValueOnce(new Promise((resolve) => (list = resolve)));
  activate('/work/a', 'a');
  useFileTreeMemory.getState().update(daemonScopedKey('/work/a'), () => ({ expanded: ['src'], scrollTop: 80 }));
  render(tree('a'));
  fireEvent.keyDown(await row('src'), { key: 'Tab' });
  expect(viewport().scrollTop).toBe(0);
  contentHeight = height;
  await act(async () => list([file('src/a.ts')]));
  await waitFor(() => expect(viewport().scrollTop).toBe(restored));
  contentHeight = 600;
  await act(async () => fireEvent.click(screen.getByTestId('file-tree-row-src')));
  expect(viewport().scrollTop).toBe(restored);
});

it('saves 500 expanded paths per root, dropping older ones but never an ancestor', () => {
  const expanded = ['src', ...Array.from({ length: 499 }, (_, i) => 'src/dir' + i)];
  const { result } = renderHook(() => [useFolderExpansion('src'), useFolderExpansion('src/new')] as const, {
    wrapper: ({ children }) => <FileTreeMemoryRoot value="root">{children}</FileTreeMemoryRoot>,
  });
  act(() => useFileTreeMemory.getState().update('root', () => ({ expanded, scrollTop: 0 })));
  act(() => result.current[1][1](true));
  expect(result.current.map(([open]) => open)).toEqual([true, true]);
  const saved = JSON.parse(localStorage.getItem(KEY)!).state.roots[0][1].expanded;
  expect(saved).toHaveLength(500);
  expect(saved).toEqual(expect.arrayContaining(['src', 'src/new']));
  expect(saved).not.toContain('src/dir0');
});

it('evicts the least recently updated root when saving the 51st', () => {
  const { update } = useFileTreeMemory.getState();
  for (let i = 0; i < 50; i++) update('root' + i, () => ({ expanded: ['src'], scrollTop: 0 }));
  update('root0', (previous) => ({ ...previous, scrollTop: 1 }));
  update('root50', () => ({ expanded: ['src'], scrollTop: 0 }));
  const kept = useFileTreeMemory.getState().roots.map(([root]) => root);
  expect(kept).toEqual(['root50', 'root0', ...Array.from({ length: 48 }, (_, i) => 'root' + (49 - i))]);
});
