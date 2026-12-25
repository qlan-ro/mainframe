import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, expect, onTestFinished, vi } from 'vitest';
import { useDirectoryPicker } from '@/features/files/use-directory-picker';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { useActiveBasesStore } from '@/store/active-bases-store';
import { useEditorStore } from '@/store/editor';
import { subscribeToFileIntents } from '@/store/intent-subscriber';
import { useLayoutStore } from '@/store/layout';
import { useOverlaysStore } from '@/store/overlays';
import { useWorkspaceFilesPanel } from '@/store/workspace-files-panel';
import { local, request } from './workspace-files-daemon';

vi.mock('@/features/sessions/use-active-identity', () => ({
  useActiveIdentity: () => useActiveBasesStore((s) => (s.tree ? s.tree : NO_PROJECT)),
}));
vi.mock('@/features/sessions/use-projects', () => ({ useProjects: () => ({ projects: [] }) }));
vi.mock('@/features/sessions/runtime/use-thread-items', () => ({ useThreadItems: () => [] }));
vi.mock('@assistant-ui/react', async (original) => ({
  ...(await original<object>()),
  useAui: () => ({}),
  useAuiState: (read: (state: unknown) => unknown) => read({ threads: { threadItems: [] } }),
}));
vi.mock('@/features/run/use-launch-actions', () => ({ useLaunchActions: () => ({ configs: [], scopeStatuses: {} }) }));
vi.mock('@/features/files/use-recent-files', () => ({ useRecentFiles: () => [] }));
vi.mock('@/features/editor/inline-comments/use-send-review', () => ({ useSendReview: () => vi.fn() }));
vi.mock('@/lib/daemon/use-daemon-is-local', () => ({ useDaemonIsLocal: () => getActiveDaemon().kind === 'local' }));
vi.mock('@/lib/lsp', () => ({ getLspLanguage: () => null, lspClientManager: {} }));
vi.mock('@/lib/daemon/ws-client', () => ({
  daemonWs: { subscribeFile: vi.fn(), unsubscribeFile: vi.fn(), onFileChange: () => () => {} },
}));

const NO_PROJECT = { noProject: true };
const panes = () => useLayoutStore.getState().run?.panes ?? [];
const first = () => panes()[0]!;
const row = (path: string) => screen.findByTestId('directory-picker-row-' + path);
const click = (id: string) => fireEvent.click(screen.getByTestId(id));
const menu = () => fireEvent.pointerDown(screen.getByRole('button', { name: 'Open in workspace' }), { button: 0 });

function scope(worktreePath?: string, projectId = 'p', projectPath = '/repo') {
  const bases = { projectPath, worktreePath };
  const identity = {
    ...bases,
    projectId,
    chatId: worktreePath ? 'topic' : 'main',
    draftFolder: undefined,
    daemonId: getActiveDaemon().id,
    port: 4321,
  };
  act(() =>
    useActiveBasesStore.getState().setActiveBases(bases, projectId + ':' + (worktreePath ?? projectPath), identity),
  );
}

function palette(value: string) {
  act(() => useOverlaysStore.getState().setPaletteOpen(true));
  fireEvent.change(screen.getByTestId('search-palette-input'), { target: { value } });
}

async function select(path: string, from: 'empty' | 'menu' | 'palette' = 'menu') {
  if (from === 'menu' && screen.queryByRole('button', { name: 'Open in workspace' })) {
    menu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Open file…' }));
  } else if (from === 'palette') {
    palette('>open file');
    click('search-palette-command-row-open-file');
  } else click('workspace-picker-open-file');
  expect(screen.getByRole('dialog')).toHaveAccessibleName('Select file');
  fireEvent.click(await row(path));
}

async function pick(...args: Parameters<typeof select>) {
  await select(...args);
  await act(async () => click('directory-picker-confirm'));
}

beforeAll(async () => {
  await import('@/features/editor/EditorTab');
  await import('@/features/viewers/viewer-router');
});

beforeEach(() => {
  vi.stubGlobal('fetch', request.mockReset());
  setActiveDaemon(local);
  useOverlaysStore.setState({ paletteOpen: false });
  scope();
  useWorkspaceFilesPanel.setState({ openByScope: {} });
  useEditorStore.setState({ buffers: new Map() });
  useLayoutStore.setState({ layout: { top: ['chat'], topFlex: {} }, run: null });
  onTestFinished(subscribeToFileIntents());
});

afterEach(() => {
  act(() => useDirectoryPicker.getState().resolve(null));
  vi.unstubAllGlobals();
  setActiveDaemon(local);
});

function splitWorkspace() {
  const split = first();
  const scopeKey = useActiveBasesStore.getState().scopeKey!;
  const shell = { id: 'shell', kind: 'terminal' as const, title: 'zsh', scopeKey };
  const left = { id: 'left', active: shell.id, tabs: [shell] };
  act(() => useLayoutStore.setState({ run: { dir: 'v', flex: [1, 1], panes: [left, split] } }));
}

export { panes, first, row, click, menu, scope, palette, select, pick, splitWorkspace };
