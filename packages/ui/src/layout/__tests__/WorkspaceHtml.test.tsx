import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { EditorView, runScopeHandlers } from '@codemirror/view';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Toaster } from '@/components/ui/sonner';
import { MarkdownBody } from '@/features/chat/parts/markdown-text';
import { FilePickerDialog } from '@/features/files/FilePickerDialog';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { HostProvider } from '@/lib/host';
import { useActiveBasesStore } from '@/store/active-bases-store';
import { editorBufferKey, useEditorStore } from '@/store/editor';
import { subscribeToFileIntents } from '@/store/intent-subscriber';
import { useLayoutStore } from '@/store/layout';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { useWorkspaceFilesPanel } from '@/store/workspace-files-panel';
import { WorkspaceSurface } from '../surfaces/WorkspaceSurface';

const identity = { projectId: 'p', chatId: 'c', projectPath: '/repo', worktreePath: '/repo/wt' };
const file = 'report.HtMl';
const main = '/repo/' + file;
const local = getActiveDaemon();
const host = new FakeHostBridge();
const openPath = vi.spyOn(host.fs, 'openPath');
const markup = '<html>\n<body>\n<div>\n  Worktree';
const other = '<html>\n<body>\n<div>\n  Main';
let saved: string;
const save = vi.fn(async (_port: number, _project: string, _path: string, content: string, _chat?: string) => {
  saved = content;
});
const entry = { name: file, path: file, type: 'file' };

vi.mock('@assistant-ui/react', async (original) => ({
  ...(await original<typeof import('@assistant-ui/react')>()),
  useAui: () => ({}),
  useAuiState: (select: (s: object) => unknown) => select({ threads: { threadItems: [] } }),
}));
vi.mock('@/features/sessions/use-active-identity', () => ({ useActiveIdentity: () => identity }));
vi.mock('@/features/sessions/use-active-draft-config', () => ({ useActiveDraftConfig: () => undefined }));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({
  useDaemonPort: () => 4321,
  useKnownDaemonPort: () => 4321,
}));
vi.mock('@/lib/daemon/use-daemon-is-local', () => ({ useDaemonIsLocal: () => getActiveDaemon().kind === 'local' }));
vi.mock('@/lib/api/files', async (original) => ({
  ...(await original<typeof import('@/lib/api/files')>()),
  getFileTree: async () => [entry],
  searchFiles: async () => [entry],
  saveProjectFile: (...args: Parameters<typeof save>) => save(...args),
}));

function respond(_url: string, init: RequestInit): Response | Promise<Response> {
  const request = JSON.parse(String(init.body));
  const external = request.path === main;
  if (request.ticket) {
    return new Response(request.ticket.startsWith('e') ? other : saved, {
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
  }
  const location = external
    ? { absolutePath: main, access: 'external' }
    : { absolutePath: '/repo/wt/' + file, access: 'worktree' };
  const data =
    request.purpose === 'source'
      ? { ...location, content: external ? other : saved }
      : { ...location, documentId: 'd'.repeat(22), ticket: (external ? 'e' : 'w').repeat(43) };
  return Response.json({ success: true, data });
}

const fetchFile = vi.fn(respond);
const pane = () => useLayoutStore.getState().run!.panes[0]!;
const open = (path = file) => act(() => emitSurfaceIntent({ type: 'open-file', path }));
const source = () => fireEvent.click(screen.getByRole('button', { name: 'Open source' }));
const reload = () => fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
const native = () => screen.getByRole('button', { name: 'Open in browser' });

function show(visible = true) {
  return (
    <HostProvider host={host}>
      <TooltipProvider>
        <WorkspaceSurface visible={visible} />
        <Toaster />
      </TooltipProvider>
    </HostProvider>
  );
}

async function loaded(content: string) {
  const frame = await screen.findByTestId('html-preview-frame');
  await waitFor(() => expect(frame).toHaveAttribute('srcdoc', content));
  fireEvent.load(frame);
  return frame;
}

async function editor() {
  const root = await screen.findByTestId('editor-code', {}, { timeout: 5000 });
  return EditorView.findFromDOM(root.querySelector('.cm-content')!)!;
}

function saveKey(view: EditorView) {
  return act(async () => {
    runScopeHandlers(view, new KeyboardEvent('keydown', { key: 's', keyCode: 83, ctrlKey: true }), 'editor');
  });
}

let unsubscribe: () => void;
beforeEach(() => {
  vi.clearAllMocks();
  saved = markup;
  vi.stubGlobal('fetch', fetchFile);
  useEditorStore.setState({ buffers: new Map(), viewStates: new Map(), revealTargets: new Map() });
  useLayoutStore.setState({ run: null, activeSessionId: null, sessions: new Map() });
  useActiveBasesStore.getState().setActiveBases(identity, 'p:/repo/wt');
  useWorkspaceFilesPanel.getState().setOpen(false);
  unsubscribe = subscribeToFileIntents();
});
afterEach(() => {
  unsubscribe();
  vi.unstubAllGlobals();
  setActiveDaemon(local);
});

it('loads only on first display and exposes just the saved file in the sandbox and local action', async () => {
  open();
  const { rerender } = render(show(false));
  expect(fetchFile).not.toHaveBeenCalled();
  rerender(show());
  expect(native()).toBeDisabled();
  expect(screen.getByRole('status')).toBeVisible();
  const frame = await loaded(markup);
  expect(frame.getAttribute('sandbox')).toBe('');
  expect(frame).toHaveAttribute('referrerpolicy', 'no-referrer');
  expect(screen.queryByRole('status')).toBeNull();
  const location = screen.getByRole('textbox', { name: 'Document location' });
  expect(location).toHaveValue(file);
  expect(location).toHaveAttribute('readonly');
  fireEvent.click(native());
  expect(openPath).toHaveBeenCalledWith('/repo/wt/' + file);
  const [url, init] = fetchFile.mock.calls[0]!;
  expect(url).toBe(local.baseUrl + '/api/workspace-html');
  expect(JSON.parse(String(init.body))).toEqual({ purpose: 'preview', path: file, projectId: 'p', chatId: 'c' });
  open();
  expect(screen.getByTestId('html-preview-frame')).toBe(frame);
});

it('clears a failed reload, names the file, and retries in the same remote tab', async () => {
  setActiveDaemon({ ...local, kind: 'remote', id: 'remote', baseUrl: 'https://remote.test' });
  open();
  render(show());
  await loaded(markup);
  expect(native()).toBeDisabled();
  const id = pane().active;
  fetchFile.mockReturnValueOnce(Response.json({ success: false, error: 'Access denied' }, { status: 403 }));
  reload();
  expect(screen.queryByTestId('html-preview-frame')).toBeNull();
  expect(await screen.findByRole('alert')).toHaveTextContent('Access denied');
  expect(await screen.findByTestId('toast-description')).toHaveTextContent(file);
  saved = '<p>Allowed</p>';
  open();
  await loaded(saved);
  expect(pane().active).toBe(id);
  expect(screen.queryByRole('alert')).toBeNull();
  await waitFor(() => expect(screen.queryByTestId('toast-description')).toBeNull());
});

it.each(['close', 'daemon', 'scope', 'reload'])('ignores a late response after %s', async (change) => {
  let resolve!: (response: Response) => void;
  const delayed = new Promise<Response>((done) => {
    resolve = done;
  });
  fetchFile.mockImplementationOnce(() => delayed);
  open();
  render(show());
  if (change === 'close') act(() => useLayoutStore.getState().closeRunTab(pane().id, pane().active!));
  if (change === 'daemon') setActiveDaemon({ ...local, id: 'next' });
  if (change === 'scope') act(() => useActiveBasesStore.setState({ scopeKey: 'p:/elsewhere' }));
  if (change === 'reload') {
    reload();
    await loaded(markup);
  }
  await act(async () => resolve(Response.json({ success: false, error: 'Old request' }, { status: 403 })));
  expect(screen.queryByText(/Old request/)).toBeNull();
  if (change === 'close' || change === 'reload') expect(fetchFile.mock.calls[0]![1].signal?.aborted).toBe(true);
});

it('opens one permanent preview from the tree, picker, reply path and Open file menu', async () => {
  useWorkspaceFilesPanel.getState().setOpen(true);
  render(
    <TooltipProvider>
      <FilePickerDialog />
      <MarkdownBody text={'/repo/wt/' + file} />
      {show()}
    </TooltipProvider>,
  );
  const row = await screen.findByTestId('file-tree-row-' + file);
  fireEvent.click(row);
  const frame = await loaded(markup);
  fireEvent.doubleClick(row);
  fireEvent.contextMenu(row);
  expect(screen.queryByText('Keep open')).toBeNull();
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
  act(() => emitSurfaceIntent({ type: 'open-file-picker' }));
  fireEvent.change(screen.getByTestId('file-picker-input'), { target: { value: 'rep' } });
  fireEvent.click(await screen.findByTestId('file-picker-row-' + file));
  const link = screen.getByTestId('chat-fileref-' + file);
  fireEvent.click(link);
  fireEvent.contextMenu(link);
  fireEvent.click(screen.getByRole('menuitem', { name: 'Open file' }));
  expect(screen.getByTestId('html-preview-frame')).toBe(frame);
  expect(pane().tabs).toMatchObject([{ kind: 'html', mode: 'permanent' }]);
  expect(screen.getByTestId('workspace-files-panel')).toBeVisible();
});

it('keeps unsaved source across reload, follows inline code positions, and reloads a save', async () => {
  open();
  render(
    <TooltipProvider>
      <MarkdownBody text={'`/repo/wt/' + file + ':4:3`'} />
      {show()}
    </TooltipProvider>,
  );
  await loaded(markup);
  source();
  const view = await editor();
  expect(view.state.doc.toString()).toBe(markup);
  fireEvent.click(screen.getByTestId('chat-fileref-' + file));
  expect(view.state.selection.main.head).toBe(markup.indexOf('Worktree'));
  act(() => emitSurfaceIntent({ type: 'open-file', path: file, line: 0 }));
  expect(view.state.selection.main.head).toBe(0);
  act(() => view.dispatch({ changes: { from: 0, insert: 'Draft' } }));
  open();
  reload();
  await loaded(markup);
  source();
  const draft = await editor();
  expect(draft.state.doc.toString()).toBe('Draft' + markup);
  await saveKey(draft);
  expect(save).toHaveBeenCalledExactlyOnceWith(4321, 'p', file, 'Draft' + markup, 'c');
  open();
  reload();
  await loaded('Draft' + markup);
  expect(pane().tabs).toHaveLength(2);
});

it('keeps the main checkout read-only on a line jump and reopen even with an old buffer', async () => {
  useEditorStore.getState().setBuffer(editorBufferKey(main, identity), 'stale draft', true);
  open(main);
  render(show());
  await loaded(other);
  act(() => emitSurfaceIntent({ type: 'open-file', path: main, line: 3, character: 2 }));
  const view = await editor();
  expect(view.state.selection.main.head).toBe(other.indexOf('Main'));
  expect(view.state.readOnly).toBe(true);
  await saveKey(view);
  open(main);
  source();
  const reopened = await editor();
  expect(reopened.state.doc.toString()).toBe(other);
  expect(reopened.state.readOnly).toBe(true);
  expect(screen.getByTestId('editor-tab-readonly')).toBeVisible();
  await saveKey(reopened);
  expect(save).not.toHaveBeenCalled();
});
