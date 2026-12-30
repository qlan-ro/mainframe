/** This Mac and two paired workers, each a fake daemon behind `fetch` and `WebSocket`, with the real sidebar over them. */
import {
  AssistantRuntimeProvider,
  useAui,
  useAuiState,
  useExternalStoreRuntime,
  useRemoteThreadListRuntime,
} from '@assistant-ui/react';
import type { AssistantRuntime, ThreadMessage } from '@assistant-ui/react';
import { render } from '@testing-library/react';
import { useEffect, useMemo, type ReactNode } from 'react';
import { VirtuosoMockContext } from 'react-virtuoso';
import { vi } from 'vitest';
import type { Chat, DaemonEvent, IdleArchiveRequest, Project, ProjectBot } from '@qlan-ro/mainframe-types';
import { SidebarProvider } from '@/components/ui/sidebar';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useComposerDraft } from '@/features/chat/runtime/use-composer-draft';
import { CHAT_ATTACHMENT_ADAPTER } from '@/features/chat/runtime/use-chat-thread-runtime';
import { ActiveDaemonProvider, useActiveDaemon } from '@/features/daemon/active-daemon-context';
import { OfflineLine } from '@/features/daemon/OfflineLine';
import { useDaemonRegistry } from '@/features/daemon/use-daemon-registry';
import { useRecentChatNavigation } from '@/features/recent-chats/use-recent-chats';
import { useShortcutDispatcher } from '@/features/shortcuts/use-shortcut-dispatcher';
import { useSessionNavigator } from '@/features/side-chat/use-session-navigator';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { setHostForTesting } from '@/lib/host';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { useLastSessionStore } from '@/store/last-session';
import { useArrivingDraft } from '../new-thread/arriving-draft';
import { useAwaySession } from '../new-thread/away-session';
import { AwaySession } from '../new-thread/AwaySession';
import { useColumnGuest } from '../new-thread/column-guest';
import { useColumnGuests } from '../new-thread/use-column-guests';
import { useNewThreadSwitchPending } from '../new-thread/new-thread-switch-pending';
import { makeChatsRemoteAdapter } from '../runtime/chats-remote-adapter';
import { DaemonPortProvider, useDaemonPort } from '../runtime/daemon-port-context';
import { useWorkerIndex } from '../runtime/use-worker-index';
import { SessionSidebar } from '../SessionSidebar';
import { useSessionListRouter } from '../ws/use-session-list-router';

export const NOW = Date.now();
const LOCAL_PORT = 4100;

type Pushed = Partial<Chat> & { id: string };

export class FakeWorker {
  online = true;
  old = false;
  projects: Project[] = [];
  chats: Chat[] = [];
  bots: ProjectBot[] = [];
  /** Every change asked of it, as `METHOD path body`. */
  changes: string[] = [];
  reads = 0;
  sockets = new Set<FakeSocket>();
  private gates = new Map<string, Promise<void>>();

  constructor(readonly baseUrl: string) {}

  /** Keeps the answer to every `GET path` back until the returned function is called. */
  hold(path: string): () => void {
    let release = () => {};
    this.gates.set(path, new Promise((resolve) => (release = resolve)));
    return () => {
      this.gates.delete(path);
      release();
    };
  }
  async answer(method: string, path: string, body?: string): Promise<Response> {
    await this.gates.get(path);
    if (!this.online) throw new TypeError('Failed to fetch');
    if (path === '/health') return Response.json({ status: 'ok' });
    if (path === '/api/chats') this.reads++;
    if (method !== 'GET') this.changes.push([method, path, body].filter(Boolean).join(' '));
    const data = this.route(method, path, body);
    return data === undefined
      ? Response.json({ error: 'Not found' }, { status: 404 })
      : Response.json({ success: true, data });
  }
  private route(method: string, path: string, body?: string): unknown {
    if (path === '/api/projects/continuation-worker-id') return { id: this.baseUrl };
    if (path === '/api/projects') return this.projects;
    if (path === '/api/chats') return this.chats.filter((c) => !(c.temporary && c.parentChatId)).map(this.shown);
    if (/\/bots$/.test(path)) return { bots: this.bots, instructions: '' };
    const talkingTo = /\/bots\/([^/]+)\/conversation$/.exec(path)?.[1];
    if (talkingTo) return this.chats.find((c) => c.id === this.bots.find((b) => b.id === talkingTo)?.chatId);
    if (path === '/api/tags') return [];
    const [, id, action] = /^\/api\/chats\/([^/]+)(?:\/([\w-]+))?$/.exec(path) ?? [];
    const chat = this.chats.find((c) => c.id === id);
    const seen = action === 'archive-idle' ? (JSON.parse(body!) as IdleArchiveRequest) : undefined;
    const side = seen?.sideChat;
    if (side && !this.chats.some((c) => c.id === side.id && c.updatedAt === side.updatedAt)) return undefined;
    if ((action === 'archive' || seen) && chat) {
      chat.status = 'archived';
      return {};
    }
    if (action === 'tags') return ['release'];
    return method === 'GET' && action ? undefined : chat && this.shown(chat);
  }
  private shown = (chat: Chat): Chat => {
    const side = this.chats.find((c) => c.id === chat.sideChatId);
    return side && !this.old ? { ...chat, sideChatUpdatedAt: side.updatedAt } : chat;
  };
  /** The daemon's own change: it stores it and tells everyone connected. */
  update(change: Pushed): void {
    this.chats = this.chats.map((c) => (c.id === change.id ? { ...c, ...change } : c));
    const chat = this.shown(this.chats.find((c) => c.id === change.id)!);
    this.send({ type: 'chat.updated', chat } as DaemonEvent);
  }
  send(event: DaemonEvent): void {
    this.sockets.forEach((socket) => socket.onmessage?.({ data: JSON.stringify(event) }));
  }
  goOffline(): void {
    this.online = false;
    [...this.sockets].forEach((socket) => socket.close());
  }
}

export const workers = {
  local: new FakeWorker(`http://127.0.0.1:${LOCAL_PORT}`),
  studio: new FakeWorker('https://studio.example'),
  den: new FakeWorker('https://den.example'),
  /** This person's workspace on a project worker, reached by a Cloud ticket and not paired. */
  team: new FakeWorker('https://7465616d.workers.example'),
};
const workerAt = (url: string) => {
  const { host } = new URL(url);
  return Object.values(workers).find((worker) => new URL(worker.baseUrl).host === host);
};

/** What the site that is asked about the internet answers. */
export const internet = { on: true };

class FakeSocket {
  static readonly OPEN = 1;
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  private readonly worker: FakeWorker | undefined;

  constructor(private readonly url: string) {
    this.worker = workerAt(url);
    queueMicrotask(() => {
      if (this.readyState !== 0) return;
      if (!this.worker?.online) return this.close();
      this.readyState = 1;
      this.worker.sockets.add(this);
      this.onopen?.();
    });
  }
  /** ACP, as far as a rename needs it. */
  send(data: string): void {
    if (!this.url.includes('/acp/')) return;
    const { id, method, params } = JSON.parse(data);
    if (id === undefined) return;
    if (method === 'session/set_title') this.worker!.changes.push(`RENAME ${params.sessionId} ${params.title}`);
    const info = { name: 'mainframe-daemon', version: '1.0.0' };
    const result =
      method === 'initialize'
        ? { protocolVersion: 2, info, capabilities: { session: { title: {} } } }
        : { title: params?.title };
    queueMicrotask(() => this.onmessage?.({ data: JSON.stringify({ jsonrpc: '2.0', id, result }) }));
  }
  close(): void {
    this.readyState = 3;
    this.worker?.sockets.delete(this);
    this.onclose?.();
  }
}

export const project = (id: string, name: string) => ({ id, name, path: `/srv/${id}` }) as Project;

/** `minutes` is how long ago it last changed. */
export const chat = (id: string, title: string, projectId: string, minutes: number, extra: Partial<Chat> = {}) =>
  ({
    id,
    title,
    projectId,
    adapterId: 'claude',
    status: 'active',
    displayStatus: 'idle',
    createdAt: new Date(NOW - 86_400_000).toISOString(),
    updatedAt: new Date(NOW - minutes * 60_000).toISOString(),
    ...extra,
  }) as Chat;

function useStubThreadRuntime(): AssistantRuntime {
  const threadId = useAuiState((s) => s.threadListItem.id);
  const ownsComposer = useAuiState((s) => s.threads.mainThreadId === s.threadListItem.id);
  const adapters = { attachments: CHAT_ATTACHMENT_ADAPTER };
  const onNew = async () => {};
  const runtime = useExternalStoreRuntime<ThreadMessage>({ isRunning: false, messages: [], adapters, onNew });
  useComposerDraft(runtime, { threadId, ownsComposer, shownInTab: false });
  return runtime;
}

/** What `AppShell` mounts beside the chrome. */
function Runtime() {
  useSessionListRouter();
  useColumnGuests();
  useWorkerIndex();
  useArrivingDraft();
  useRecentChatNavigation();
  useShortcutDispatcher();
  useSessionNavigator(useDaemonPort());
  return null;
}

/** The message box, and which worker's chat is on screen or what has the column in its place. */
function Column() {
  const { composer } = useAui();
  const text = useAuiState((s) => s.composer.text);
  const open = useAuiState((s) => s.threadListItem?.remoteId);
  const guest = useColumnGuest();
  const away = useAwaySession((s) => s.away);
  return (
    <>
      {away && <AwaySession away={away} />}
      <output data-testid="on-screen">{guest ? guest.row : `${getActiveDaemon().id}/${open ?? 'draft'}`}</output>
      <input data-testid="message" value={text} onChange={(e) => composer.setText(e.target.value)} />
    </>
  );
}

function Shell({ port, extra }: { port: number; extra: ReactNode }) {
  const adapter = useMemo(() => makeChatsRemoteAdapter(port), [port]);
  const runtime = useRemoteThreadListRuntime({ runtimeHook: useStubThreadRuntime, adapter });
  return (
    <SidebarProvider>
      <AssistantRuntimeProvider runtime={runtime}>
        <SessionSidebar />
        <OfflineLine />
        <Column />
        <Runtime />
        {extra}
      </AssistantRuntimeProvider>
    </SidebarProvider>
  );
}

/** What a test needs from inside the window on screen. */
export const shown = {} as { switchTo: ReturnType<typeof useActiveDaemon>['switchTo'] };

/** The worker menu, which knows how to reach each worker. */
function Registry() {
  useDaemonRegistry();
  const { switchTo } = useActiveDaemon();
  useEffect(() => void (shown.switchTo = switchTo), [switchTo]);
  return null;
}

function App({ extra }: { extra: ReactNode }) {
  const { target } = useActiveDaemon();
  const port = Number(new URL(target.baseUrl).port) || 443;
  return (
    <DaemonPortProvider port={port}>
      <Registry />
      <Shell key={target.id} port={port} extra={extra} />
    </DaemonPortProvider>
  );
}

export async function installWorkers() {
  for (const worker of Object.values(workers)) {
    Object.assign(worker, { online: true, projects: [], chats: [], bots: [], changes: [], reads: 0 });
    worker.sockets.clear();
  }
  internet.on = true;
  useLastSessionStore.setState({ lastSessionId: null });
  useNewThreadSwitchPending.setState({ count: 0, targetProjectId: undefined });
  vi.stubGlobal('WebSocket', FakeSocket);
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    if (url.startsWith('https://github.com/')) return internet.on ? new Response() : Promise.reject(new TypeError());
    const worker = workerAt(url);
    if (!worker) throw new TypeError('Failed to fetch');
    return worker.answer(init.method ?? 'GET', new URL(url).pathname, init.body as string | undefined);
  });
  const host = new FakeHostBridge({ daemon: { port: LOCAL_PORT } });
  for (const id of ['studio', 'den']) {
    await host.daemons.upsert({ id, kind: 'remote', label: id === 'studio' ? 'Studio' : 'Den', host: `${id}.example` });
    await host.daemons.setToken(id, `${id}-token`);
  }
  setHostForTesting(host);
  setActiveDaemon({ id: 'local', kind: 'local', label: 'This Mac', baseUrl: workers.local.baseUrl, token: null });
}

/** `extra` stands in the window beside the sidebar and the chat. */
export const show = (extra: ReactNode = null) =>
  render(
    <VirtuosoMockContext.Provider value={{ viewportHeight: 900, itemHeight: 28 }}>
      <TooltipProvider>
        <ActiveDaemonProvider>
          <App extra={extra} />
        </ActiveDaemonProvider>
      </TooltipProvider>
    </VirtuosoMockContext.Provider>,
  );
