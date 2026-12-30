/**
 * A project of two folders and a worktree behind the real session list, draft store, folder picker, file tree, tabs
 * and editor. Only the daemon is fake: it has a disk, and finds the folder as `workspace/scope.rs` does.
 */
import { useEffect } from 'react';
import { AssistantRuntimeProvider, useAui, type AssistantClient } from '@assistant-ui/react';
import { EditorView } from '@codemirror/view';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, expect, onTestFinished, vi } from 'vitest';
import type { Chat, DaemonEvent, DaemonTarget } from '@qlan-ro/mainframe-types';
import type { SessionDraft } from '@qlan-ro/mainframe-client-core/sessions/session-cwd';

const fake = vi.hoisted(() => ({
  chats: [] as Chat[],
  created: 0,
  handlers: new Set<(event: DaemonEvent) => void>(),
  watched: vi.fn(),
}));
vi.mock('@/lib/daemon/acp-sessions', () => ({
  createAcpSession: vi.fn(async (_port: number, adapterId: string, draft: SessionDraft) => {
    const { projectId, boundProjectPath, worktree } = draft;
    const where = { projectId, boundProjectPath, worktreePath: worktree?.path, branchName: worktree?.branchName };
    const chat = { id: `chat-${(fake.created += 1)}`, adapterId, ...where, title: 'New one', status: 'active' } as Chat;
    fake.chats = [chat, ...fake.chats];
    return chat;
  }),
  resolveChatCwd: async () => '/src/web',
}));
vi.mock('@/lib/daemon/acp-session-config', () => ({ applySetupConfig: vi.fn(async () => undefined) }));
vi.mock('@/lib/api/chats', () => ({
  getChat: vi.fn(async (_port: number, id: string) => fake.chats.find((chat) => chat.id === id)),
  listChats: vi.fn(async () => fake.chats),
  getChatWorkflowRuns: vi.fn(async () => []),
  resumeChat: vi.fn(async () => undefined),
  chatExists: vi.fn(async () => true),
  archiveChat: vi.fn(async (_port: number, id: string) => {
    fake.chats = fake.chats.filter((chat) => chat.id !== id);
    return { worktree: null };
  }),
}));
vi.mock('@/lib/daemon/acp-clients', () => {
  const listen = vi.fn(() => () => {});
  const client = {
    ensureConnected: vi.fn(async () => undefined),
    onSessionUpdate: listen,
    onPermissionRequest: listen,
    onElicitationRequest: listen,
    onRequestCancelled: listen,
    onGap: listen,
    resume: vi.fn(async () => ({})),
  };
  return { getAcpFacadeClient: () => client, resetAcpFacadeClients: vi.fn() };
});
vi.mock('@/lib/lsp', () => ({ getLspLanguage: () => null, lspClientManager: { inFolder: () => ({}) } }));
vi.mock('@/lib/daemon/use-daemon-is-local', () => ({ useDaemonIsLocal: () => true }));
vi.mock('@/lib/daemon/ws-client', () => {
  const call = vi.fn();
  return {
    daemonWs: {
      connected: true,
      send: call,
      subscribe: call,
      unsubscribe: call,
      subscribeFile: fake.watched,
      unsubscribeFile: call,
      onFileChange: () => () => {},
      subscribeConnection: () => () => {},
      onEvent: (handler: (event: DaemonEvent) => void) => {
        fake.handlers.add(handler);
        return () => fake.handlers.delete(handler);
      },
    },
    DaemonWsClient: class {},
  };
});

import { SidebarProvider } from '@/components/ui/sidebar';
import { TooltipProvider } from '@/components/ui/tooltip';
import { environmentPatch } from '@/features/chat/composer/strips/draft-environment';
import { DraftFolderPicker } from '@/features/chat/composer/strips/DraftFolderPicker';
import { FilesPanel } from '@/features/files/FilesPanel';
import { applySetup } from '@/features/sessions/new-thread/move-draft';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import {
  getDraftConfig,
  patchDraftConfig,
  setDraftConfig,
  useDraftConfigStore,
} from '@/features/sessions/runtime/draft-config';
import { createForLocal } from '@/features/sessions/runtime/new-thread-coordinator';
import { useSessionsThreadList } from '@/features/sessions/runtime/use-sessions-thread-list';
import { useActiveDraftConfig } from '@/features/sessions/use-active-draft-config';
import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import { useSyncActiveBases } from '@/features/sessions/use-sync-active-bases';
import { useSessionListRouter } from '@/features/sessions/ws/use-session-list-router';
import { EditorTabBody } from '@/layout/surfaces/EditorTabBody';
import { useScopedRun } from '@/layout/surfaces/use-scoped-run';
import { applySetupConfig } from '@/lib/daemon/acp-session-config';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { useEditorStore } from '@/store/editor';
import { subscribeToFileIntents } from '@/store/intent-subscriber';
import { useLayoutStore } from '@/store/layout';
import { useProjectsStore } from '@/store/projects';
import { activeFileTab } from '@/store/run-pane-file-tabs';
import { emitSurfaceIntent } from '@/store/surface-intents';

const PORT = 4321;
const baseUrl = `http://127.0.0.1:${PORT}`;
const LOCAL: DaemonTarget = { id: 'local', kind: 'local', label: 'Local', baseUrl, token: null };
const original = getActiveDaemon();

export const WEB = '/src/web';
export const API = '/src/api';
export const WORKTREE = '/src/web/.worktrees/feature';
export const NOTES = 'notes.txt';
export const REPORT = 'report.html';
const FOLDERS = [WEB, API, WORKTREE];
export const textOf = (path: string) => `text of ${path}`;

let disk: Record<string, string>;
/** The files that no longer hold what they started with. */
export const changed = () => Object.fromEntries(Object.entries(disk).filter(([path, text]) => text !== textOf(path)));
export const watched = () => fake.watched.mock.lastCall;

const ok = (data: unknown) => Response.json({ success: true, data });
const refuse = (error: string) => Response.json({ success: false, error }, { status: 400 });

type Place = { chatId?: string | null; folder?: string | null };
function scopeOf({ chatId, folder }: Place): string {
  if (chatId && folder) throw new Error('chatId and folder cannot be combined');
  if (folder && !FOLDERS.includes(folder)) throw new Error('Unknown folder');
  const chat = chatId ? fake.chats.find(({ id }) => id === chatId) : undefined;
  if (chatId && !chat) throw new Error('Unknown chat');
  return folder ?? chat?.worktreePath ?? chat?.boundProjectPath ?? WEB;
}

function htmlSource({ path, ...place }: Place & { path: string }) {
  const root = scopeOf(place);
  const absolutePath = path.startsWith('/') ? path : `${root}/${path}`;
  const access = !absolutePath.startsWith(`${root}/`) ? 'external' : root === WORKTREE ? 'worktree' : 'project';
  return { absolutePath, access, content: disk[absolutePath] };
}

function answer(pathname: string, query: URLSearchParams, init: RequestInit): unknown {
  const body = init.body ? JSON.parse(String(init.body)) : {};
  const root = () => scopeOf({ chatId: query.get('chatId'), folder: query.get('folder') });
  switch (`${init.method ?? 'GET'} ${pathname}`) {
    case 'GET /api/projects':
      return [{ id: 'p1', name: 'Shop', path: WEB, kind: 'named', createdAt: '', lastOpenedAt: '' }];
    case 'GET /api/projects/p1/folders':
      return [WEB, API];
    case 'GET /api/projects/p1/tree':
      return [NOTES, `only-in-${root().split('/').pop()}.txt`].map((name) => ({ name, path: name, type: 'file' }));
    case 'GET /api/projects/p1/files':
      return { path: query.get('path'), content: disk[`${root()}/${query.get('path')}`], contained: true };
    case 'PUT /api/projects/p1/files':
      disk[`${scopeOf(body)}/${body.path}`] = body.content;
      return { path: body.path };
    case 'POST /api/workspace-html':
      return htmlSource(body);
    default:
      throw new Error(`Not found: ${pathname}`);
  }
}
async function daemon(input: string, init: RequestInit = {}): Promise<Response> {
  const { pathname, searchParams } = new URL(input);
  try {
    return ok(answer(pathname, searchParams, init));
  } catch (error) {
    return refuse((error as Error).message);
  }
}

let client: AssistantClient;

function Body() {
  const aui = useAui();
  useEffect(() => void (client = aui), [aui]);
  useSessionListRouter();
  useSyncActiveBases(PORT, useActiveIdentity());
  const draft = useActiveDraftConfig();
  const tab = activeFileTab(useScopedRun().run);
  return (
    <>
      {draft && <DraftFolderPicker localId={aui.threads.getState().mainThreadId} projectId="p1" draft={draft} />}
      <FilesPanel />
      {tab && <EditorTabBody key={tab.id} tab={tab} />}
    </>
  );
}
function App() {
  return (
    <AssistantRuntimeProvider runtime={useSessionsThreadList()}>
      <SidebarProvider>
        <Body />
      </SidebarProvider>
    </AssistantRuntimeProvider>
  );
}

const flush = () => act(async () => new Promise((resolve) => setTimeout(resolve, 60)));
const main = () => client.threads.getState().mainThreadId;
const content = () => document.querySelector<HTMLElement>('.cm-content')!;
const view = () => EditorView.findFromDOM(content())!;
export const text = () => view().state.doc.toString();
export const type = (added: string) => act(() => view().dispatch({ changes: { from: 0, insert: added } }));

/** The folder the panel names, and the files it lists. */
export function panel() {
  const names = screen
    .getByTestId('file-tree')
    .querySelector('[aria-label^="Files of "]')
    ?.getAttribute('aria-label')
    ?.slice('Files of '.length);
  return { names, lists: screen.getAllByTestId(/^file-tree-row-/).map((row) => row.textContent) };
}
export async function openFile(path: string) {
  if (path === REPORT) act(() => emitSurfaceIntent({ type: 'open-file', path, source: true }));
  else fireEvent.click(await screen.findByTestId(`file-tree-row-${path}`));
  await screen.findByTestId('editor-code');
  await flush();
}
export async function save() {
  fireEvent.keyDown(content(), { key: 's', code: 'KeyS', keyCode: 83, ctrlKey: true });
  await flush();
}

export async function pickSecondFolder() {
  fireEvent.pointerDown(await screen.findByTestId('composer-folder-picker'), { button: 0 });
  fireEvent.click(await screen.findByTestId('composer-folder-option-1'));
  await flush();
  expect(screen.getByTestId('composer-folder-picker')).toHaveTextContent('api');
}
/** What picking an existing worktree in the branch menu does (DraftBranchPicker). */
export async function pickWorktree() {
  act(() => patchDraftConfig(main(), environmentPatch({ kind: 'worktree', path: WORKTREE, branch: 'feature' })));
  await flush();
}
/** What the branch menu does to leave a worktree: back to the folder picked before. */
export async function leaveWorktree() {
  act(() => patchDraftConfig(main(), environmentPatch({ kind: 'local' })));
  await flush();
}
/** What Undo does after a pick (`moveDraft`). */
export async function pickThenUndo() {
  const before = getDraftConfig(main())!;
  await pickSecondFolder();
  await failFirstMessage();
  act(() => applySetup(main(), before));
  await flush();
}
/** The chat is created, then its setup fails, which keeps it for a retry. */
export async function failFirstMessage() {
  vi.mocked(applySetupConfig).mockRejectedValueOnce(new Error('setup failed'));
  await act(async () => expect(createForLocal(main(), PORT)).rejects.toThrow('setup failed'));
}
/** The first send creates the chat, and the daemon announces it. */
export async function sendFirstMessage() {
  await act(async () => void (await client.threadListItem.initialize()));
  const chat = fake.chats[0]!;
  act(() => fake.handlers.forEach((send) => send({ type: 'chat.created', chat } as DaemonEvent)));
  await flush();
}

async function newSession() {
  await act(async () => client.threads.switchToNewThread());
  await flush();
  const tuning = { planMode: false, effort: null, fast: false, ultracode: false, adaptiveThinking: false };
  const setup = { adapterId: 'claude', model: 'opus', permissionMode: 'default' as const, ...tuning };
  act(() => setDraftConfig(main(), { projectId: 'p1', ...setup }));
  await waitFor(() => expect(screen.getByTestId(`file-tree-row-${NOTES}`)).toBeInTheDocument());
}

beforeAll(async () => void (await import('@/features/editor/EditorTab')));
beforeEach(async () => {
  const paths = FOLDERS.flatMap((folder) => [NOTES, REPORT].map((name) => `${folder}/${name}`));
  disk = Object.fromEntries(paths.map((path) => [path, textOf(path)]));
  fake.chats = [];
  fake.handlers.clear();
  vi.stubGlobal('fetch', daemon);
  setActiveDaemon(LOCAL);
  useProjectsStore.setState({ projects: [], loading: true, listed: false });
  useDraftConfigStore.setState({ drafts: new Map() });
  useEditorStore.setState({ buffers: new Map(), revealTargets: new Map() });
  useLayoutStore.setState({ run: null });
  onTestFinished(subscribeToFileIntents());
  render(
    <DaemonPortProvider port={PORT}>
      <TooltipProvider>
        <App />
      </TooltipProvider>
    </DaemonPortProvider>,
  );
  await flush();
  await newSession();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  setActiveDaemon(original);
});
