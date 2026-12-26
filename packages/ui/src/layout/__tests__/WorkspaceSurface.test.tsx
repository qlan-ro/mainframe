/** Which tab bodies the workspace mounts, with what, and what its second pane adds. */
import { act, fireEvent, render as rtlRender, screen, within } from '@testing-library/react';
import { beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { SmartLink } from '@/features/chat/smart-actions/SmartLink';
import { useArtifactLabels } from '@/features/artifact-library/tab-context';
import { useConfirmBridge } from '@/lib/confirm-bridge';
import { useActiveBasesStore } from '@/store/active-bases-store';
import { subscribeToFileIntents } from '@/store/intent-subscriber';
import { useWorkspaceFilesPanel } from '@/store/workspace-files-panel';
import { editorBufferKey, useEditorStore } from '@/store/editor';
import { useLayoutStore } from '@/store/layout';
import type { RunTab } from '@/store/run-pane';
import { useSandboxStore } from '@/store/sandbox';
import { onSurfaceIntent, type SurfaceIntent } from '@/store/surface-intents';

const PATH = '/work/feat-x';
const SCOPE = `proj-A:${PATH}`;
const { identity, stub } = vi.hoisted(() => ({
  identity: { projectId: 'proj-A', chatId: 'chat-1', worktreePath: undefined as string | undefined },
  stub: (name: string) => (props: object) => {
    const shown = props as { config?: string; path?: string };
    if (shown.config === 'broken' || shown.path === 'broken.ts') throw new Error('broken body');
    return <div data-testid={`${name}-body`} data-props={JSON.stringify(props)} />;
  },
}));
vi.mock('@assistant-ui/react', async (original) => ({
  ...(await original<typeof import('@assistant-ui/react')>()),
  useAuiState: (select: (state: { threads: { threadItems: never[] } }) => unknown) =>
    select({ threads: { threadItems: [] } }),
}));
vi.mock('@/features/workspace-chat/ConversationTabBody', () => ({ ConversationTabBody: stub('conversation') }));
vi.mock('@/features/files/FileTree', () => ({ FileTree: stub('tree') }));
vi.mock('@/features/preview/PreviewInstance', () => ({ PreviewInstance: stub('preview') }));
vi.mock('@/features/url-tab/UrlTabInstance', () => ({ UrlTabInstance: stub('url') }));
vi.mock('@/features/terminal/TerminalInstance', () => ({ TerminalInstance: stub('terminal') }));
vi.mock('@/features/run/ConsolePane', () => ({ ConsolePane: stub('console') }));
vi.mock('@/features/editor/EditorTab', () => ({ EditorTab: stub('editor') }));
vi.mock('@/features/sessions/use-active-identity', () => ({ useActiveIdentity: () => identity }));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({
  useDaemonPort: () => 4321,
  useKnownDaemonPort: () => 4321,
}));
vi.mock('@/lib/daemon/use-daemon-is-local', () => ({ useDaemonIsLocal: () => true }));
vi.mock('@/features/run/use-launch-actions', () => ({
  useLaunchActions: () => ({ configs: [], scopeStatuses: {}, handleLaunch: vi.fn(), handleStop: vi.fn() }),
}));

import { TitleBarWorkspace } from '../TitleBarWorkspace';
import { WorkspaceSurface } from '../surfaces/WorkspaceSurface';

const render = () => rtlRender(<WorkspaceSurface />, { wrapper: TooltipProvider });
const bodies = (kind: string) =>
  screen.queryAllByTestId(`${kind}-body`).map((body) => JSON.parse(body.dataset.props!) as unknown);
const openPanes = (...panes: RunTab[][]) =>
  useLayoutStore.setState({
    run: {
      dir: 'v',
      flex: [1, 1],
      panes: panes.map((tabs, i) => ({ id: `pane-${i + 1}`, tabs, active: tabs[0]!.id })),
    },
  });

beforeEach(() => {
  identity.worktreePath = PATH;
  useLayoutStore.setState({
    layout: { top: ['chat', 'workspace'], topFlex: {} },
    sessions: new Map(),
    activeSessionId: null,
  });
  useSandboxStore.setState({ processStatuses: { 'proj-B:/other': { dev: 'running' }, [SCOPE]: { dev: 'running' } } });
});

it("mounts each tab of the session's scope in the body for its kind, and no tab of another scope", async () => {
  const url = 'http://localhost:5173/';
  openPanes([
    { id: 'web', kind: 'preview', title: 'dev', config: 'dev', scopeKey: SCOPE },
    { id: 'leak', kind: 'preview', title: 'dev', config: 'dev', scopeKey: 'proj-B:/other' },
    { id: 'logs', kind: 'console', title: 'dev', config: 'dev', scopeKey: SCOPE },
    { id: 'shell', kind: 'terminal', title: 'zsh', scopeKey: SCOPE },
    { id: 'site', kind: 'url', title: 'localhost:5173', url, scopeKey: SCOPE },
    { id: 'file', kind: 'code', title: 'index.ts', path: 'src/index.ts', scopeKey: SCOPE },
  ]);
  render();
  await screen.findByTestId('terminal-body');
  const scope = { scopeKey: SCOPE, projectId: 'proj-A' };
  expect(bodies('preview')).toEqual([{ tabId: 'web', config: 'dev', visible: true, port: null, ...scope }]);
  expect(bodies('console')).toEqual([{ scopeKey: SCOPE, processName: 'dev', variant: 'full' }]);
  expect(bodies('terminal')).toEqual([{ terminalId: 'shell', visible: false }]);
  expect(bodies('url')).toEqual([{ tabId: 'site', url, visible: false, ...scope }]);
  expect(bodies('editor')).toEqual([]);

  act(() => useLayoutStore.getState().activateRunTab('pane-1', 'site'));
  expect(bodies('url')).toEqual([{ tabId: 'site', url, visible: true, ...scope }]);
  expect(bodies('preview')).toEqual([expect.objectContaining({ tabId: 'web', visible: false })]);

  act(() => useLayoutStore.getState().activateRunTab('pane-1', 'file'));
  await screen.findByTestId('editor-body');
  expect(bodies('editor')).toEqual([{ tabId: 'file', path: 'src/index.ts' }]);
});

function muteReports() {
  const report = vi.spyOn(console, 'error').mockImplementation(() => {});
  onTestFinished(() => report.mockRestore());
}

it('says which tab broke, and keeps the others', () => {
  muteReports();
  openPanes([
    { id: 'web', kind: 'preview', title: 'Web', config: 'broken', scopeKey: SCOPE },
    { id: 'logs', kind: 'console', title: 'dev', config: 'dev', scopeKey: SCOPE },
  ]);
  render();
  expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t show Web');
  expect(bodies('console')).toHaveLength(1);
  act(() => useLayoutStore.getState().activateRunTab('pane-1', 'logs'));
  expect(screen.queryByRole('alert')).toBeNull();
});

it('calls the file of a broken tab safe only while all its edits are saved, and tries again with the next file', async () => {
  muteReports();
  const file = (path: string): RunTab => ({ id: 'file', kind: 'code', title: path, path, scopeKey: SCOPE });
  openPanes([file('broken.ts')]);
  render();
  expect(await screen.findByRole('alert')).toHaveTextContent('The file is safe');

  const key = editorBufferKey('broken.ts', identity);
  act(() => useEditorStore.setState({ buffers: new Map([[key, { dirty: true } as never]]) }));
  expect(screen.getByRole('alert')).not.toHaveTextContent('safe');

  act(() => openPanes([file('good.ts')]));
  expect(await screen.findByTestId('editor-body')).toBeInTheDocument();
  expect(screen.queryByRole('alert')).toBeNull();
});

it("gives a tab from before per-tab scopes the project's first running scope", () => {
  identity.worktreePath = undefined;
  openPanes([{ id: 'web', kind: 'preview', title: 'dev', config: 'dev' }]);
  render();
  expect(bodies('preview')).toEqual([expect.objectContaining({ scopeKey: SCOPE, projectId: 'proj-A' })]);
});

it('gives a second pane its own tabs, + and un-split, which asks before it ends a terminal and closes that pane alone', async () => {
  const shell = (id: string): RunTab => ({ id, kind: 'terminal', title: id, scopeKey: SCOPE });
  openPanes([shell('one')], [shell('two')]);
  render();
  expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['two']);
  const second = within(screen.getByTestId('workspace-pane-pane-2'));
  expect(second.getAllByRole('button').map((button) => button.ariaLabel)).toEqual([
    'Close two',
    'Open in workspace',
    'Close pane',
  ]);

  fireEvent.click(second.getByRole('button', { name: 'Close pane' }));
  expect(useConfirmBridge.getState().pending?.body).toContain('two');
  expect(useLayoutStore.getState().run!.panes).toHaveLength(2);
  await act(async () => useConfirmBridge.getState().resolve(true));
  expect(useLayoutStore.getState().run!.panes.map((pane) => pane.id)).toEqual(['pane-1']);
  expect(useLayoutStore.getState().layout.top).toEqual(['chat', 'workspace']);
});

it.each([
  { gesture: 'click', filesOpen: true, href: '/work/docs/a.md', path: '/work/docs/a.md' },
  { gesture: 'menu', filesOpen: false, href: 'file:///work/feat-x/docs/a.md', path: 'docs/a.md' },
])(
  'opens a transcript link by $gesture in the visible fork pane with Files open = $filesOpen',
  async ({ gesture, filesOpen, href, path }) => {
    useActiveBasesStore.getState().setActiveBases({ worktreePath: PATH, projectPath: '/work' }, SCOPE);
    useWorkspaceFilesPanel.getState().setOpen(filesOpen);
    openPanes(
      [{ id: 'hidden', kind: 'terminal', title: 'shell', scopeKey: 'other' }],
      [{ id: 'fork', kind: 'chat', title: 'Fork', role: 'fork', chatId: 'fork-id' }],
    );
    onTestFinished(subscribeToFileIntents());
    rtlRender(
      <TooltipProvider>
        <SmartLink href={href}>Document</SmartLink>
        <TitleBarWorkspace />
        <WorkspaceSurface />
      </TooltipProvider>,
    );
    const pane = within(screen.getByTestId('workspace-pane-pane-2'));
    expect(pane.getByTestId('conversation-body')).toBeVisible();
    const link = screen.getByRole('link', { name: 'Document' });
    if (gesture === 'menu') {
      fireEvent.contextMenu(link);
      fireEvent.click(screen.getByRole('menuitem', { name: 'Open file' }));
    } else {
      fireEvent.click(link);
    }
    expect(await pane.findByTestId('editor-body')).toBeVisible();
    expect(screen.getByRole('tab', { selected: true })).toHaveTextContent('a.md');
    expect(bodies('editor')).toEqual([expect.objectContaining({ path })]);
    expect(Boolean(screen.queryByTestId('workspace-files-panel'))).toBe(filesOpen);
  },
);

const DRAFT = { projectId: 'proj-1', draftId: 'draft-1' };
it.each<[string, Omit<RunTab, 'id'>, SurfaceIntent]>([
  [
    'a page',
    { kind: 'url', title: 'Docs', url: 'https://example.org/' },
    { type: 'open-url-tab', url: 'https://example.org/', paneId: undefined },
  ],
  [
    'an artifact, under the name its page showed,',
    { kind: 'artifact', title: 'Artifact', artifact: DRAFT },
    { type: 'open-artifact-tab', title: 'Docs', target: DRAFT },
  ],
])('can reopen %s from a closed pane, only in the session that closed it', async (_name, tab, intent) => {
  useLayoutStore.setState({ activeSessionId: 'chat-1' });
  useActiveBasesStore.getState().setActiveBases({ worktreePath: PATH }, SCOPE);
  useArtifactLabels.setState(new Map([[DRAFT, { title: 'Docs', privateDraft: true }]]), true);
  openPanes(
    [{ id: 'run', kind: 'console', title: 'dev', scopeKey: SCOPE }],
    [{ ...tab, id: 'closed', scopeKey: SCOPE }],
  );
  render();
  await act(async () => fireEvent.click(screen.getByTestId('workspace-pane-close-pane-2')));
  act(() => useLayoutStore.getState().closeRunTab('pane-1', 'run'));
  expect(screen.getByTestId('workspace-picker-reopen')).toHaveTextContent('Reopen Docs');
  act(() => useLayoutStore.getState().setActiveSession('chat-2'));
  expect(screen.queryByTestId('workspace-picker-reopen')).toBeNull();

  act(() => useLayoutStore.getState().setActiveSession('chat-1'));
  const opened: SurfaceIntent[] = [];
  onTestFinished(onSurfaceIntent((it) => void opened.push(it)));
  fireEvent.click(screen.getByTestId('workspace-picker-reopen'));
  expect(opened).toEqual([intent]);
});
