import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { EditorView, runScopeHandlers } from '@codemirror/view';
import { toast } from 'sonner';
import { afterEach, beforeEach, expect, vi } from 'vitest';
import type { HtmlPreviewStatus } from '@qlan-ro/mainframe-types';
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
import { useWorkspaceFilesPanel } from '@/store/workspace-files-panel';
import { WorkspaceSurface } from '../surfaces/WorkspaceSurface';

export const identity = { projectId: 'p', chatId: 'c', projectPath: '/repo', worktreePath: '/repo/wt' };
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
export const previewStatus = vi.fn<(chatId: string) => Promise<HtmlPreviewStatus>>();
export const previewListeners = new Set<(event: { type: string; chatId?: string }) => void>();
vi.mock('@/lib/api/html-previews', () => ({
  getHtmlPreviewStatus: (chatId: string) => previewStatus(chatId),
  getLiveHtmlUrl: async (chatId: string, call: string) => {
    if (call === 'gone') throw new Error('Preview not found');
    return `http://daemon/live/${chatId}/${call}`;
  },
}));
vi.mock('@/lib/daemon/ws-client', async (original) => {
  const { daemonWs } = await original<typeof import('@/lib/daemon/ws-client')>();
  vi.spyOn(daemonWs, 'onEvent').mockImplementation((listener) => {
    previewListeners.add(listener as never);
    return () => previewListeners.delete(listener as never);
  });
  return { daemonWs };
});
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
export const source = () => fireEvent.click(screen.getByRole('button', { name: 'Open source' }));
export const reload = () => fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
export const native = () => screen.getByRole('button', { name: 'Open in browser' });

export function show(visible = true) {
  return (
    <HostProvider host={host}>
      <TooltipProvider>
        <WorkspaceSurface visible={visible} />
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
  previewListeners.clear();
  previewStatus.mockReset().mockResolvedValue({ enabled: false, live: null });
  links.clear();
  denied.clear();
  saved = markup;
  vi.stubGlobal('fetch', fetchFile);
  useEditorStore.setState({ buffers: new Map(), viewStates: new Map(), revealTargets: new Map() });
  useLayoutStore.setState({ run: null, activeSessionId: null, sessions: new Map() });
  useActiveBasesStore.getState().setActiveBases(identity, 'p:/repo/wt');
  useWorkspaceFilesPanel.getState().setOpen(false);
  unsubscribe = subscribeToFileIntents();
});
afterEach(() => {
  toast.dismiss();
  unsubscribe();
  vi.unstubAllGlobals();
  setActiveDaemon(local);
});
