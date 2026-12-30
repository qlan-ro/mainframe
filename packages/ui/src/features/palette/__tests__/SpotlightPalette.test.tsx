import { beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { StoreApi } from 'zustand';
import { useOverlaysStore } from '@/store/overlays';

const openSessionPlace = vi.hoisted(() => vi.fn());
vi.mock('@/features/sessions/open-session-place', async (original) => ({
  ...(await original<object>()),
  openSessionPlace,
}));

const { getGitStatus, listChats, searchFiles, emit, switchToThread, openBot, lsp } = vi.hoisted(() => ({
  getGitStatus: vi.fn(),
  listChats: vi.fn(),
  searchFiles: vi.fn(),
  emit: vi.fn(),
  switchToThread: vi.fn(),
  openBot: vi.fn(),
  lsp: { hasClient: vi.fn(), ensureClient: vi.fn(), getWorkspaceSymbols: vi.fn(), holdFolder: () => () => {} },
}));
const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('@/lib/api/http', async (importOriginal) => ({ ...(await importOriginal<object>()), request }));
vi.mock('@/lib/api/chats', () => ({ listChats }));
vi.mock('@/lib/api/files', () => ({ searchFiles }));
vi.mock('@/lib/api/git', () => ({
  getGitStatus,
}));
vi.mock('@/lib/lsp', () => ({
  lspClientManager: lsp,
  initLspPort: async () => {},
  getLspLanguage: () => null,
}));
vi.mock('@/store/surface-intents', () => ({ emitSurfaceIntent: emit, onSurfaceIntent: () => () => {} }));
vi.mock('@/features/shortcuts/platform', () => ({ isMacPlatform: () => true }));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({ useDaemonPort: () => 1 }));
vi.mock('@/features/sessions/use-active-identity', async () => {
  const { create } = await import('zustand');
  return { useActiveIdentity: create(() => ({})) };
});
vi.mock('@/features/projects/bot-directory', async (original) => ({
  ...(await original<typeof import('@/features/projects/bot-directory')>()),
  useOpenBot: () => openBot,
}));
vi.mock('@/features/sessions/use-projects', () => ({
  useProjects: () => ({
    projects: [
      { id: 'p', name: 'Alpha' },
      { id: 'q', name: 'Beta' },
    ],
  }),
}));
const session = (id: string, title: string, custom: object) => ({ id, remoteId: id, title, status: 'regular', custom });
const threadItems = [
  session('c1', 'Build palette', { projectId: 'p', vendorSessionId: 'provider-1' }),
  session('c2', 'Fix the editor', { projectId: 'unknown' }),
  session('c3', 'Build a scratch chat', { projectId: 'mainframe-no-project', noProject: true }),
];
vi.mock('@assistant-ui/react', async (original) => ({
  ...(await original<object>()),
  useAui: () => ({ threads: { switchToThread } }),
  useAuiState: (select: (state: unknown) => unknown) => select({ threads: { threadItems } }),
}));

const { useDirectory } = await import('@/features/projects/bot-listings');
const { useUiPrefs } = await import('@/store/ui-prefs');
const { useActiveIdentity } = await import('@/features/sessions/use-active-identity');
const { SpotlightPalette } = await import('../SpotlightPalette');
const workIn = (place: { chatId?: string; draftFolder?: string }) =>
  (useActiveIdentity as unknown as StoreApi<object>).setState({ projectId: 'p', projectPath: '/p', ...place }, true);

const get = (name: string) => screen.getByTestId(`search-palette-${name}`);
const type = (value: string) => fireEvent.change(get('input'), { target: { value } });
/** What the worker answers: the bookmarks of each session, and one page of text matches. */
const answerWith = (hits: object[], bookmarks: Record<string, object[]> = {}) =>
  request.mockImplementation(async (_method: string, url: string) => {
    const chat = /chats\/([^/]+)\/bookmarks$/.exec(url)?.[1];
    return chat ? (bookmarks[chat] ?? []) : { hits, skipped: 0, elapsedMs: 1 };
  });
const rows = () => screen.queryAllByTestId(/^search-palette-\w+-row-/).map((row) => row.textContent);

const open = () => act(() => useOverlaysStore.getState().setPaletteOpen(true));
const openArchived = (chats: object[]) => {
  fireEvent.keyDown(get('input'), { key: 'Escape' });
  listChats.mockResolvedValueOnce(chats);
  act(() => useOverlaysStore.getState().setPaletteOpen(true, 'archived'));
};

beforeEach(() => {
  vi.resetAllMocks();
  answerWith([]);
  workIn({ chatId: 'c1' });
  const chat = { projectId: 'p', adapterId: 'claude', status: 'active' };
  listChats.mockResolvedValue(threadItems.map(({ id, title }) => ({ id, title, ...chat })));
  getGitStatus.mockResolvedValue([
    { path: 'src/a.ts', status: 'M' },
    { path: 'docs/b.md', status: '??' },
  ]);
  searchFiles.mockResolvedValue([{ name: 'z.ts', path: 'src/z.ts', type: 'file', exact: false }]);
  lsp.hasClient.mockReturnValue(true);
  lsp.getWorkspaceSymbols.mockResolvedValue([{ name: 'Foo', kind: 12, path: 'src/Foo.ts', line: 4 }]);
  useDirectory.setState({ entries: new Map() });
  act(() => useOverlaysStore.setState({ paletteOpen: false }));
  render(<SpotlightPalette />);
  expect(screen.queryByTestId('search-palette-input')).toBeNull();
  open();
});

it('opens on the sessions with the open one last, then the projects, and closes on Escape or on switching to one', () => {
  expect(get('input')).toHaveAttribute('placeholder', 'Search sessions, projects, bots, files, commands…');
  expect(rows()).toEqual(['Fix the editor', 'Build a scratch chatNo project', 'Build paletteAlpha', 'Alpha', 'Beta']);
  fireEvent.keyDown(get('input'), { key: 'Escape' });
  expect(useOverlaysStore.getState().paletteOpen).toBe(false);

  open();
  fireEvent.click(get('session-row-c1'));
  expect(switchToThread).toHaveBeenCalledExactlyOnceWith('c1');
  expect(emit).toHaveBeenCalledExactlyOnceWith({ type: 'activate-surface', surface: 'chat' });
  expect(useOverlaysStore.getState().paletteOpen).toBe(false);
});

it.each([
  ['> sett ', 'Commands', 'Run a command…', ['Settings…⌘,'], { type: 'open-settings' }],
  [
    '@ Foo',
    'Symbols',
    'Go to symbol…',
    ['Foosrc/Foo.tsfn'],
    { type: 'open-file', path: 'src/Foo.ts', line: 4, character: 0 },
  ],
  ['#', 'Files', 'Search project files…', ['a.tssrcM', 'b.mddocsA'], { type: 'open-diff', path: 'src/a.ts' }],
  ['# B.md', 'Files', 'Search project files…', ['b.mddocsA'], { type: 'open-diff', path: 'docs/b.md' }],
])('typing "%s" lists %s and opens the one picked', async (query, chip, placeholder, listed, intent) => {
  if (query.startsWith('#')) searchFiles.mockResolvedValue([]);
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
  await waitFor(() => expect(searchFiles).toHaveBeenCalledExactlyOnceWith(1, 'p', 'zzz', 'c1'));
  await act(async () => found([]));
  expect(await screen.findByTestId('search-palette-empty')).toHaveTextContent('No matches');

  type('PALETTE');
  await waitFor(() => expect(rows()).toEqual(['Build paletteAlpha', 'z.tssrc']));
  fireEvent.click(get('file-row-src/z.ts'));
  expect(emit).toHaveBeenCalledExactlyOnceWith({ type: 'open-file', path: 'src/z.ts', resolved: true });
});

it.each<[string, string, () => void]>([
  ['@', 'Type a symbol name', () => {}],
  ['#', 'No changed files', () => getGitStatus.mockResolvedValue([])],
  ['#zzz', 'No matches', () => {}],
  ['#', 'Couldn’t search', () => getGitStatus.mockRejectedValue(new Error('offline'))],
  ['@Foo', 'Couldn’t search', () => lsp.getWorkspaceSymbols.mockRejectedValue(new Error('no server'))],
  ['zzz', 'Couldn’t search', () => searchFiles.mockRejectedValue(new Error('offline'))],
])('typing "%s" with nothing to list says "%s"', async (query, text, arrange) => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  arrange();
  if (query.startsWith('#')) searchFiles.mockResolvedValue([]);
  type(query);
  expect(await screen.findByText(text)).toBeInTheDocument();
  expect(rows()).toEqual([]);
});

it.each([
  ['zzz', 'file-row-src/z.ts', searchFiles],
  ['@Foo', 'symbol-row-src/Foo.ts:4', lsp.getWorkspaceSymbols],
])('typing "%s" hides what the folder picked before has as soon as another is picked', async (query, row, read) => {
  act(() => workIn({ draftFolder: '/src/web' }));
  type(query);
  await screen.findByTestId(`search-palette-${row}`);
  read.mockReturnValue(new Promise(() => {}));
  act(() => workIn({ draftFolder: '/src/api' }));
  expect(rows()).toEqual([]);
});

it('asks the TypeScript server for symbols once one is named', async () => {
  type('@');
  await act(() => new Promise((resolve) => setTimeout(resolve, 260)));
  expect(lsp.getWorkspaceSymbols).not.toHaveBeenCalled();
  type('@Foo');
  await waitFor(() =>
    expect(lsp.getWorkspaceSymbols).toHaveBeenCalledExactlyOnceWith('p', 'typescript', 'Foo', undefined),
  );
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

const BOTS = [
  { id: 'lead', name: 'Ada', coordinator: true, chatId: 'c2' },
  { id: 'qa', name: 'QA reviewer', chatId: 'c3' },
];
const listing = (bots: object[]) => ({ loading: false, data: { bots } as never });

it('lists a bot once, under its project, and its chat under no other name', () => {
  act(() =>
    useDirectory.setState({
      entries: new Map([
        ['p', listing(BOTS)],
        ['q', listing([BOTS[1]!])],
      ]),
    }),
  );
  expect(rows()).toEqual(['Build paletteAlpha', 'Alpha', 'Beta', 'QA reviewerAlpha']);
});

it.each([
  ['beta', 'project-row-q', ['q', undefined]],
  ['review', 'bot-row-qa', ['p', BOTS[1]]],
])('typing "%s" finds it, and picking it leaves Settings for its conversation', (query, row, opened) => {
  act(() => useDirectory.setState({ entries: new Map([['p', listing(BOTS)]]) }));
  act(() => useUiPrefs.getState().setSidebarView('settings'));
  type(query);
  fireEvent.click(get(row));
  expect(openBot).toHaveBeenCalledExactlyOnceWith(...opened);
  expect(useUiPrefs.getState().sidebarView).toBe('chats');
  expect(useOverlaysStore.getState().paletteOpen).toBe(false);
});

it('marks an archived title and opens it', async () => {
  listChats.mockResolvedValueOnce([{ id: 'old', title: 'Release notes', projectId: 'p', status: 'archived' }]);
  type('release');
  const row = await screen.findByTestId('search-palette-session-row-old');
  expect(row).toHaveTextContent('Archived');
  fireEvent.click(row);
  expect(switchToThread).toHaveBeenCalledExactlyOnceWith('old');
});

it('gives a matching command first place without a prefix', async () => {
  type('new');
  await waitFor(() => expect(rows()[0]).toContain('New session'));
});

it('opens Find at the last match when a conversation snippet is chosen', async () => {
  const { useFindInChatStore } = await import('@/features/chat/find/find-in-chat-store');
  answerWith([{ id: 'c1', role: 'assistant', snippet: 'Retry after a timeout' }]);
  type('timeout');
  const row = await screen.findByTestId(/^search-palette-conversation-row-/);
  expect(row).toHaveTextContent('Claude: Retry after a timeout');
  fireEvent.click(row);
  expect(useFindInChatStore.getState()).toMatchObject({
    query: 'timeout',
    isOpen: true,
    pendingPosition: Number.MAX_SAFE_INTEGER,
  });
});

it('finds bookmarks of every session below the session names, lists all for "bookmarks", and opens the message', async () => {
  const at = (month: number, day: number) => new Date(new Date().getFullYear(), month, day).getTime();
  const saved: Record<string, object[]> = {
    b1: [{ messageId: 'm1', excerpt: 'Why two retries and build?', turnTime: at(0, 10) }],
    b3: [{ messageId: 'm3', excerpt: 'What does CORS cache?', turnTime: at(0, 2) }],
  };
  answerWith([], saved);
  listChats.mockResolvedValue([
    { id: 'b1', title: 'Build palette', projectId: 'p', status: 'active' },
    { id: 'b3', title: 'Scratch', projectId: 'mainframe-no-project', noProject: true, status: 'active' },
  ]);
  type('build');
  const row = await screen.findByTestId('search-palette-bookmark-row-m1');
  expect(row).toHaveTextContent('Why two retries and build?AlphaJan 10');
  expect(rows().slice(0, 2)).toEqual(['Build paletteAlpha', row.textContent]);

  type('bookmarks');
  await waitFor(() => expect(rows().slice(0, 2)).toEqual([row.textContent, 'What does CORS cache?No projectJan 2']));
  fireEvent.click(get('bookmark-row-m3'));
  expect(openSessionPlace).toHaveBeenCalledExactlyOnceWith({ chatId: 'b3', messageId: 'm3' });
});

it('shows only archived sessions and filters them by project', async () => {
  openArchived([
    { id: 'old', title: 'Prior', status: 'archived', projectId: 'q' },
    { id: 'active', title: 'Beta', status: 'active', projectId: 'q' },
  ]);
  type('Beta');
  await waitFor(() => expect(rows()).toEqual(['PriorBeta']));
});

it('lists a changed file once before other file matches and opens its diff', async () => {
  searchFiles.mockResolvedValue(['src/a.ts', 'test/a.ts'].map((path) => ({ path, name: 'a.ts' })));
  fireEvent.click(screen.getByRole('button', { name: /Files/ }));
  type('#a.ts');
  await screen.findByTestId('search-palette-file-row-test/a.ts');
  expect(rows()).toEqual(['a.tssrcM', 'a.tstest']);
  fireEvent.keyDown(get('input'), { key: 'Enter' });
  expect(emit).toHaveBeenCalledWith({ type: 'open-diff', path: 'src/a.ts' });
});

it('copies the provider session ID and omits the command before one exists', () => {
  const writeText = vi.fn();
  const old = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  try {
    type('>copy session');
    fireEvent.click(get('command-row-copy-session-id'));
    expect(writeText).toHaveBeenCalledWith('provider-1');
    act(() => workIn({ chatId: 'c2' }));
    open();
    type('>copy session');
    expect(rows()).toEqual([]);
  } finally {
    if (old) Object.defineProperty(navigator, 'clipboard', old);
    else Reflect.deleteProperty(navigator, 'clipboard');
  }
});

it('limits archived results and invites a narrower search', async () => {
  const archived = { status: 'archived', projectId: 'p' };
  openArchived(Array.from({ length: 101 }, (_, i) => ({ ...archived, id: String(i), title: 'Archived ' + i })));
  await screen.findByText(/narrow/i);
  expect(rows()).toHaveLength(100);
});
