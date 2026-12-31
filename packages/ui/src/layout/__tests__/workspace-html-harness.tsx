import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { EditorView, runScopeHandlers } from '@codemirror/view';
import { toast } from 'sonner';
import { afterAll, afterEach, beforeEach, expect, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Toaster } from '@/components/ui/sonner';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { HostProvider } from '@/lib/host';
import { useActiveBasesStore } from '@/store/active-bases-store';
import { useEditorStore } from '@/store/editor';
import { subscribeToFileIntents } from '@/store/intent-subscriber';
import { useLayoutStore } from '@/store/layout';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { FilesPanel } from '@/features/files/FilesPanel';
import { shownSide, useRightColumn } from '@/store/right-column';
import { WorkspaceSurface } from '../surfaces/WorkspaceSurface';

const inProject = { projectId: 'p', chatId: 'c', projectPath: '/repo', worktreePath: '/repo/wt', noProject: false };
export const identity = { ...inProject };
/** The chat on screen has no project. Called before the first render. */
export function withoutProject(chatId?: string) {
  Object.assign(identity, { projectId: undefined, chatId, projectPath: undefined, worktreePath: undefined });
  identity.noProject = true;
  useActiveBasesStore.getState().setActiveBases({}, null);
}
export const file = 'report.HtMl';
export const literal = 'quota\\daily #%2F?+.htm';
export const main = '/repo/' + file;
export const local = getActiveDaemon();
const host = new FakeHostBridge({ app: { getHomedir: '/repo' } });
export const getHomedir = vi.spyOn(host.app, 'getHomedir');
export const denied = new Set<string>();
export const links = new Map<string, string>();
export const openPath = vi.spyOn(host.fs, 'openPath');
export const markup = '<html>\n<body>\n<div>\n  Worktree';
export const other = '<html>\n<body>\n<div>\n  Main';
let saved: string;
export function setSaved(value: string) {
  saved = value;
}
export const save = vi.fn(async (_port: number, _project: string, _path: string, content: string, _chat?: string) => {
  saved = content;
});
const entry = { name: file, path: file, type: 'file' };

vi.mock('@assistant-ui/react', async (original) => ({
  ...(await original<typeof import('@assistant-ui/react')>()),
  useAui: () => ({}),
  useAuiState: (select: (s: object) => unknown) => select({ threads: { threadItems: [] } }),
}));
vi.mock('@/features/files/use-recent-files', () => ({ useRecentFiles: () => [] }));
vi.mock('@/features/run/use-launch-actions', () => ({ useLaunchActions: () => ({ configs: [], scopeStatuses: {} }) }));
vi.mock('@/features/sessions/use-active-identity', () => ({ useActiveIdentity: () => identity }));
vi.mock('@/features/sessions/use-active-draft-config', () => ({ useActiveDraftConfig: () => undefined }));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({
  useDaemonPort: () => 4321,
  useKnownDaemonPort: () => 4321,
}));
vi.mock('@/lib/daemon/use-daemon-is-local', () => ({ useDaemonIsLocal: () => getActiveDaemon().kind === 'local' }));
vi.mock('@/lib/api/files', async (original) => ({
  ...(await original<typeof import('@/lib/api/files')>()),
  getFileTree: async () => [entry, { ...entry, path: literal, name: literal }],
  searchFiles: async () => [entry],
  saveProjectFile: (...args: Parameters<typeof save>) => save(...args),
}));

function respond(url: string, init: RequestInit): Response | Promise<Response> {
  if (url.includes('/api/projects/p/files?'))
    return Response.json({ success: false, error: 'Path outside project' }, { status: 403 });
  if (url.includes('/api/files/external?')) return Response.json({ success: true, data: { content: other } });
  const request = JSON.parse(String(init.body));
  if (denied.has(request.path)) return Response.json({ success: false, error: 'Access denied' }, { status: 403 });
  const path = links.get(request.path) ?? request.path;
  const external = path === main;
  if (request.ticket) {
    return new Response(request.ticket.startsWith('e') ? other : saved, {
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
  }
  const location = external
    ? { absolutePath: main, access: 'external' }
    : { absolutePath: '/repo/wt/' + (path === literal ? literal : file), access: 'worktree' };
  const data =
    request.purpose === 'source'
      ? { ...location, content: external ? other : saved }
      : { ...location, documentId: 'd'.repeat(22), ticket: (external ? 'e' : 'w').repeat(43) };
  return Response.json({ success: true, data });
}

export const fetchFile = vi.fn(respond);
export const pane = () => useLayoutStore.getState().run!.panes[0]!;
export const open = (path = file) => act(() => emitSurfaceIntent({ type: 'open-file', path }));
export const source = () => fireEvent.click(screen.getByRole('radio', { name: 'Source' }));
export const reload = () => fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
export const native = () => screen.getByRole('button', { name: 'Open in browser' });

function Files() {
  return useRightColumn(shownSide) === 'files' && <FilesPanel />;
}

export function show(visible = true) {
  return (
    <HostProvider host={host}>
      <TooltipProvider>
        <WorkspaceSurface visible={visible} />
        <Files />
        <Toaster />
      </TooltipProvider>
    </HostProvider>
  );
}

export async function loaded(content: string) {
  const frame = await screen.findByTestId('html-preview-frame');
  await waitFor(() => expect(frame).toHaveAttribute('srcdoc', content));
  fireEvent.load(frame);
  return frame;
}

export async function editor() {
  const root = await screen.findByTestId('editor-code', {}, { timeout: 5000 });
  return EditorView.findFromDOM(root.querySelector('.cm-content')!)!;
}

export function saveKey(view: EditorView) {
  return act(async () => {
    runScopeHandlers(view, new KeyboardEvent('keydown', { key: 's', keyCode: 83, ctrlKey: true }), 'editor');
  });
}

let unsubscribe: () => void;
beforeEach(() => {
  vi.clearAllMocks();
  links.clear();
  denied.clear();
  saved = markup;
  Object.assign(identity, inProject);
  vi.stubGlobal('fetch', fetchFile);
  useEditorStore.setState({ buffers: new Map(), viewStates: new Map(), revealTargets: new Map() });
  useLayoutStore.setState({ run: null, activeSessionId: null, sessions: new Map() });
  useActiveBasesStore.getState().setActiveBases(identity, 'p:/repo/wt');
  useRightColumn.setState({ floating: false, sides: ['session', 'files'] });
  unsubscribe = subscribeToFileIntents();
});
afterEach(() => {
  // A mounted Toaster would remove its toasts on a timer that outlives the test file.
  cleanup();
  toast.dismiss();
  unsubscribe();
  vi.unstubAllGlobals();
  setActiveDaemon(local);
});
// Sonner drops a closed toast 200 ms later, even without its Toaster, and then needs the window.
afterAll(() => new Promise((resolve) => setTimeout(resolve, 250)));
