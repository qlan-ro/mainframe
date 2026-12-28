import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { ToolRow } from '@/features/chat/messages/turn/ToolRow';
import type { ToolPart, TurnUnit } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { ActiveDaemonProvider } from '@/features/daemon/active-daemon-context';
import { registerSideChat, unregisterSideChat } from '@/features/side-chat/side-chat-ids';
import { OwnFiles } from '@/features/workspace-chat/OwnFiles';
import type { FileTreeEntry } from '@/lib/api/files';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { useActiveBasesStore } from '@/store/active-bases-store';
import { useFileTreeMemory } from '@/store/file-tree-memory';
import { subscribeToFileIntents } from '@/store/intent-subscriber';
import { useLayoutStore } from '@/store/layout';
import { isWorkspaceFilesPanelOpen, useWorkspaceFilesPanel } from '@/store/workspace-files-panel';
import { FileTree } from '../FileTree';

const getFileTree = vi.hoisted(() => vi.fn());
vi.mock('@assistant-ui/react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@assistant-ui/react')>()),
  useAuiState: (select: (state: unknown) => unknown) =>
    select({
      thread: {},
      threads: {
        threadItems: [
          { id: 'parent', custom: { projectId: 'p1', worktreePath: '/wt/current' } },
          { id: 'other-tab', custom: { projectId: 'p1', worktreePath: '/wt/other' } },
          { id: 'other-project', custom: { projectId: 'p2', worktreePath: '/wt/current' } },
        ],
      },
    }),
}));
vi.mock('@/features/sessions/use-projects', () => ({
  useProjects: () => ({
    projects: [
      { id: 'p1', path: '/repo' },
      { id: 'p2', path: '/other-repo' },
    ],
  }),
}));
vi.mock('@/lib/api/files', () => ({ getFileTree }));
vi.mock('@/lib/daemon/dispose-daemon-session', () => ({ disposeDaemonSession: vi.fn() }));
vi.mock('@/lib/daemon/ws-client', () => ({ daemonWs: { setPort: vi.fn(), connect: vi.fn() } }));
vi.mock('@/lib/lsp', () => ({ rebindLspToActiveDaemon: vi.fn().mockResolvedValue(undefined) }));
vi.mock('@/features/daemon/reset-daemon-scoped-stores', () => ({ resetDaemonScopedStores: vi.fn() }));

const daemon = getActiveDaemon();
const scopeKey = 'p1:/wt/current';
const src: FileTreeEntry = { type: 'directory', name: 'src', path: 'src' };
const file: FileTreeEntry = { type: 'file', name: 'a.ts', path: 'src/a.ts' };
const newFile: FileTreeEntry = { type: 'file', name: 'new.ts', path: 'src/new.ts' };
const open = () => isWorkspaceFilesPanelOpen(useWorkspaceFilesPanel.getState().openByScope, scopeKey);
const row = (path: string) => screen.queryByTestId(`file-tree-row-${path}`);
const list = (children: FileTreeEntry[] | Promise<FileTreeEntry[]>) =>
  getFileTree.mockReset().mockImplementation(async (_port, _project, path) => (path === 'src' ? children : [src]));
const clickOpenFile = () => act(async () => fireEvent.click(screen.getByTestId('chat-row-open-file-file')));
let unsubscribe: () => void;

function TreePanel() {
  const visible = useWorkspaceFilesPanel((s) => isWorkspaceFilesPanelOpen(s.openByScope, scopeKey));
  return (
    <div hidden={!visible} data-testid="files-panel">
      <FileTree port={1} projectId="p1" chatId="parent" draftFolder={undefined} />
    </div>
  );
}

function show(chatId: string, path = file.path) {
  const call = { type: 'tool-call', toolName: 'Read', toolCallId: 'file', argsText: '', status: { type: 'complete' } };
  const part = { ...call, args: { file_path: path } } as unknown as ToolPart;
  render(
    <ActiveDaemonProvider>
      <OwnFiles chatId={chatId}>
        <TooltipProvider>
          <ToolRow unit={{ key: 'file', part } as TurnUnit} part={part} />
        </TooltipProvider>
      </OwnFiles>
      <TreePanel />
    </ActiveDaemonProvider>,
  );
}

beforeEach(() => {
  useLayoutStore.setState({ layout: { top: ['chat'], topFlex: {} }, run: null });
  useWorkspaceFilesPanel.setState({ openByScope: {} });
  useFileTreeMemory.setState({ roots: [] });
  const tree = { projectId: 'p1', chatId: 'parent', draftFolder: undefined, daemonId: daemon.id, port: 1 };
  const bases = { worktreePath: '/wt/current', projectPath: '/repo' };
  useActiveBasesStore.getState().setActiveBases(bases, scopeKey, tree);
  list([file]);
  Element.prototype.scrollIntoView = vi.fn();
  registerSideChat('side', 'parent');
  unsubscribe = subscribeToFileIntents();
});

afterEach(() => {
  unsubscribe();
  unregisterSideChat('side');
  setActiveDaemon(daemon);
});

it.each([
  ['side chat', 'side', 'keeps its highlight', [file], [['src'], ['src/a.ts', 'true']]],
  ['sub-agent tab with its owning chat', 'parent', 'drops a removed file', [newFile], [['src'], ['src/new.ts']]],
])(
  'opens closed Files at the target from a %s (%s), and Refresh %s',
  async (_surface, chatId, _refresh, next, rows) => {
    show(chatId);
    expect(open()).toBe(false);
    await clickOpenFile();
    expect(row('src/a.ts')).toHaveAttribute('data-highlighted', 'true');
    expect(screen.getByTestId('files-panel')).toBeVisible();
    expect(getFileTree).toHaveBeenCalledWith(1, 'p1', 'src', 'parent');

    list(next);
    fireEvent.contextMenu(screen.getByTestId('file-tree-root'));
    await act(async () => fireEvent.click(screen.getByTestId('file-tree-refresh')));
    expect(getFileTree).toHaveBeenCalledWith(1, 'p1', 'src', 'parent');
    expect(screen.getByTestId('files-panel')).toBeVisible();
    const listed = screen.getAllByTestId(/^file-tree-row-/).map(({ dataset }) => dataset);
    expect(listed.map((data) => [data.testid!.slice(14), data.highlighted].filter(Boolean))).toEqual(rows);
  },
);

it.each([
  ['another worktree', 'other-tab', file.path],
  ['another project at the same path', 'other-project', file.path],
  ['a missing file', 'parent', 'src/missing.ts'],
  ['the project root outside the current worktree', 'parent', '/repo/src/a.ts'],
])('keeps Files closed for %s', async (_surface, chatId, path) => {
  show(chatId, path);
  await clickOpenFile();
  expect(screen.getByTestId('files-panel')).not.toBeVisible();
  expect(row('src/a.ts')).toBeNull();
  expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
});

it('adds a new file to an already expanded folder before it reopens Files and scrolls to it', async () => {
  show('parent', newFile.path);
  act(() => useWorkspaceFilesPanel.getState().setOpen(true));
  fireEvent.click(await screen.findByTestId('file-tree-row-src'));
  expect(await screen.findByTestId('file-tree-row-src/a.ts')).toBeVisible();
  act(() => useWorkspaceFilesPanel.getState().setOpen(false));
  expect(row('src/new.ts')).toBeNull();

  list([file, newFile]);
  const rowsOnOpen: (HTMLElement | null)[] = [];
  const stopWatching = useWorkspaceFilesPanel.subscribe(() => {
    if (open()) rowsOnOpen.push(row('src/new.ts'));
  });
  await clickOpenFile();
  stopWatching();
  const added = row('src/new.ts');
  expect(added).toBeVisible();
  expect(added).toHaveAttribute('data-highlighted', 'true');
  expect(rowsOnOpen).toEqual([added]);
  await waitFor(() => expect(vi.mocked(Element.prototype.scrollIntoView).mock.contexts).toContain(added));
});

it('discards a reveal pending when the daemon switches, even at identical paths', async () => {
  let settle!: (entries: FileTreeEntry[]) => void;
  list(new Promise((resolve) => (settle = resolve)));
  show('parent');
  await clickOpenFile();
  await act(async () => {
    setActiveDaemon({ ...daemon, id: 'remote', kind: 'remote', baseUrl: 'https://fixture.invalid' });
    settle([file]);
  });
  expect(screen.getByTestId('files-panel')).not.toBeVisible();
  expect(row('src/a.ts')).toBeNull();
});
