/** The ⌘K palette end to end: what each mode lists, and what picking a row does. */
import { beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useOverlaysStore } from '@/store/overlays';

const { listChats, searchFiles, emit, switchToThread, lsp } = vi.hoisted(() => ({
  listChats: vi.fn(),
  searchFiles: vi.fn(),
  emit: vi.fn(),
  switchToThread: vi.fn(),
  lsp: { hasClient: vi.fn(), ensureClient: vi.fn(), getWorkspaceSymbols: vi.fn() },
}));
vi.mock('@/lib/api/chats', () => ({ listChats }));
vi.mock('@/lib/api/files', () => ({ searchFiles }));
vi.mock('@/lib/api/git', () => ({
  getGitStatus: async () => [
    { path: 'src/a.ts', status: 'M' },
    { path: 'docs/b.md', status: '??' },
  ],
}));
vi.mock('@/lib/lsp', () => ({
  lspClientManager: lsp,
  initLspPort: async () => {},
  getLspLanguage: () => null,
}));
vi.mock('@/store/surface-intents', () => ({ emitSurfaceIntent: emit, onSurfaceIntent: () => () => {} }));
vi.mock('@/features/shortcuts/platform', () => ({ isMacPlatform: () => true }));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({ useDaemonPort: () => 1 }));
vi.mock('@/features/sessions/use-active-identity', () => ({
  useActiveIdentity: () => ({ projectId: 'p', chatId: 'c1', projectPath: '/p' }),
}));
vi.mock('@/features/sessions/use-projects', () => ({
  useProjects: () => ({ projects: [{ id: 'p', name: 'Alpha' }] }),
}));
const session = (id: string, title: string, custom: object) => ({ id, remoteId: id, title, status: 'regular', custom });
const threadItems = [
  session('c1', 'Build palette', { projectId: 'p' }),
  session('c2', 'Fix the editor', { projectId: 'unknown' }),
  session('c3', 'Build a scratch chat', { projectId: 'mainframe-no-project', noProject: true }),
];
vi.mock('@assistant-ui/react', async (original) => ({
  ...(await original<object>()),
  useAui: () => ({ threads: { switchToThread } }),
  useAuiState: (select: (state: unknown) => unknown) => select({ threads: { threadItems } }),
}));

const { SpotlightPalette } = await import('../SpotlightPalette');

const get = (name: string) => screen.getByTestId(`search-palette-${name}`);
const type = (value: string) => fireEvent.change(get('input'), { target: { value } });
const rows = () => screen.queryAllByTestId(/^search-palette-\w+-row-/).map((row) => row.textContent);

const open = () => act(() => useOverlaysStore.getState().setPaletteOpen(true));

beforeEach(() => {
  vi.resetAllMocks();
  listChats.mockResolvedValue(threadItems.map(({ id, title }) => ({ id, title, projectId: 'p', status: 'active' })));
  searchFiles.mockResolvedValue([{ name: 'z.ts', path: 'src/z.ts', type: 'file', exact: false }]);
  lsp.hasClient.mockReturnValue(true);
  lsp.getWorkspaceSymbols.mockResolvedValue([{ name: 'Foo', kind: 12, path: 'src/Foo.ts', line: 4 }]);
  act(() => useOverlaysStore.setState({ paletteOpen: false }));
  render(<SpotlightPalette />);
  expect(screen.queryByTestId('search-palette-input')).toBeNull();
  open();
});

it('opens on the sessions with their project, and closes on Escape or on switching to one', () => {
  expect(get('input')).toHaveAttribute('placeholder', 'Search files…  · type > commands  @ symbols  # changes');
  expect(rows()).toEqual(['Build paletteAlpha', 'Fix the editor', 'Build a scratch chatNo project']);
  fireEvent.keyDown(get('input'), { key: 'Escape' });
  expect(useOverlaysStore.getState().paletteOpen).toBe(false);

  open();
  fireEvent.click(get('session-row-c1'));
  expect(switchToThread).toHaveBeenCalledExactlyOnceWith('c1');
  expect(emit).toHaveBeenCalledExactlyOnceWith({ type: 'activate-surface', surface: 'chat' });
  expect(useOverlaysStore.getState().paletteOpen).toBe(false);
});

it.each([
  ['> sett ', 'Commands', 'Run a command…', ['Open Settings…⌘,'], { type: 'open-settings' }],
  [
    '@ Foo',
    'Symbols',
    'Go to symbol…',
    ['Foosrc/Foo.tsfn'],
    { type: 'open-file', path: 'src/Foo.ts', line: 4, character: 0 },
  ],
  ['#', 'Changes', 'Filter changed files…', ['a.tssrcM', 'b.mddocsA'], { type: 'open-diff', path: 'src/a.ts' }],
  ['# B.md', 'Changes', 'Filter changed files…', ['b.mddocsA'], { type: 'open-diff', path: 'docs/b.md' }],
])('typing "%s" lists %s and opens the one picked', async (query, chip, placeholder, listed, intent) => {
  type(query);
  expect(get('mode-chip')).toHaveTextContent(chip);
  expect(get('input')).toHaveAttribute('placeholder', placeholder);
  await waitFor(() => expect(rows()).toEqual(listed));
  fireEvent.click(screen.getAllByTestId(/^search-palette-\w+-row-/)[0]!);
  expect(emit).toHaveBeenCalledExactlyOnceWith(intent);
});

it('searches files by default, says so while it waits, and lists what the daemon found unfiltered', async () => {
  let found!: (files: object[]) => void;
  searchFiles.mockReturnValueOnce(new Promise((resolve) => (found = resolve)));
  type(' zzz ');
  expect(screen.queryByTestId('search-palette-mode-chip')).toBeNull();
  expect(await screen.findByTestId('search-palette-loading')).toBeInTheDocument();
  expect(searchFiles).toHaveBeenCalledExactlyOnceWith(1, 'p', 'zzz', 'c1');
  await act(async () => found([]));
  expect(get('empty')).toHaveTextContent('No matches');

  type('PALETTE');
  await waitFor(() => expect(rows()).toEqual(['Build paletteAlpha', 'z.tssrc']));
  fireEvent.click(get('file-row-src/z.ts'));
  expect(emit).toHaveBeenCalledExactlyOnceWith({ type: 'open-file', path: 'src/z.ts', resolved: true });
});

it('asks the TypeScript server for symbols once one is named', async () => {
  type('@');
  await act(() => new Promise((resolve) => setTimeout(resolve, 260)));
  expect(lsp.getWorkspaceSymbols).not.toHaveBeenCalled();
  type('@Foo');
  await waitFor(() => expect(lsp.getWorkspaceSymbols).toHaveBeenCalledExactlyOnceWith('p', 'typescript', 'Foo'));
});

it('finds an older chat outside the initial list only when searching sessions', async () => {
  listChats.mockResolvedValueOnce([{ id: 'older', title: 'Previous release', projectId: 'p', status: 'ended' }]);
  type('>settings');
  expect(listChats).not.toHaveBeenCalled();
  type('previous');
  const match = await screen.findByTestId('search-palette-session-row-older');
  expect(match).toHaveTextContent('Previous release');
  fireEvent.click(match);
  expect(switchToThread).toHaveBeenCalledExactlyOnceWith('older');
});
