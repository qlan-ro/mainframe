import type { WorktreeCheck } from '@qlan-ro/mainframe-client-core/sessions/worktree-removal';
/** A paired worker behind `fetch` and `WebSocket`, under the phone's own stores, API client and socket. */
import { vi } from 'vitest';
import type { ArchiveRequest, Chat, DaemonEvent, IdleArchiveRequest, WorktreeRemoval } from '@qlan-ro/mainframe-types';
import { useServersStore } from '../../store/servers';

const BUFFER_CAP = 200;
type Chunk = { stream: 'stdout' | 'stderr'; data: string };
type Launch = { status: string; run: string; output: Chunk[] };
type ArchiveCheck = WorktreeCheck;
class Refused extends Error {}

export class FakeWorker {
  online = true;
  /** Released before archives could be conditional: it archives whatever the request adds. */
  old = false;
  chats: Chat[] = [];
  launches: Record<string, Launch> = {};
  archiveCheck: ArchiveCheck | undefined;
  /** What it answers about a worktree it was asked to delete. */
  removal: WorktreeRemoval = 'removed';
  /** What the last archive said the person was told of. */
  agreed: ArchiveRequest | undefined;
  /** Why it refuses archives and reads of its launches, once set. */
  refusal: string | undefined;
  /** What the terminal was typed into, as `run: data`. */
  typed: string[] = [];
  /** Every change asked of it, as `METHOD path`, with ` + worktree` for an archive that deletes one. */
  changes: string[] = [];
  /** The sessions an archive cut off while they worked. */
  stopped: string[] = [];
  sockets = new Set<WorkerSocket>();
  /** While set, the socket is slower than HTTP: its frames wait here. */
  late: string[] | undefined;
  private gates = new Map<string, Promise<void>>();
  private roads = new Map<string, Promise<void>>();

  constructor(
    readonly id: string,
    readonly folder = '/garden',
  ) {}

  /** Computes the answer to `METHOD path` at once, and keeps it back until the returned function is called. */
  hold(path: string): () => void {
    let release = () => {};
    this.gates.set(path, new Promise((resolve) => (release = resolve)));
    return () => {
      this.gates.delete(path);
      release();
    };
  }

  /** Lets no `METHOD path` arrive until the returned function is called. */
  delay(path: string): () => void {
    let release = () => {};
    this.roads.set(path, new Promise((resolve) => (release = resolve)));
    return () => {
      this.roads.delete(path);
      release();
    };
  }

  async answer(method: string, href: string, body?: string) {
    const { pathname, searchParams } = new URL(href);
    const road = this.roads.get(`${method} ${pathname}`);
    if (road) await road;
    if (!this.online) throw new TypeError('Network request failed');
    const deletes = searchParams.get('deleteWorktree') === 'true' ? ' + worktree' : '';
    if (method !== 'GET') this.changes.push(`${method} ${pathname}${deletes}`);
    const reply = this.reply(method, pathname, searchParams, body);
    await this.gates.get(`${method} ${pathname}`);
    if (!this.online) throw new TypeError('Network request failed');
    return reply;
  }

  private reply(method: string, path: string, query: URLSearchParams, body?: string) {
    try {
      const data = structuredClone(this.route(method, path, query, body));
      return data === undefined
        ? { status: 404, body: { success: false, error: 'Not found' } }
        : { status: 200, body: { success: true, data } };
    } catch (error) {
      if (!(error instanceof Refused)) throw error;
      return { status: 409, body: { success: false, error: error.message } };
    }
  }

  private route(method: string, path: string, query: URLSearchParams, body?: string): unknown {
    if (path === '/api/projects') return [{ id: 'garden', name: 'Garden', path: this.folder }];
    if (path === '/api/chats') return this.chats.map(this.shown);
    if (path === '/api/adapters') return [];
    const [, launch, action] = /^\/api\/projects\/garden\/launch\/(?:(\w+)\/)?(\w+)$/.exec(path) ?? [];
    if (action) return this.launchRoute(method, action, launch, body);
    const [, id, verb] = /^\/api\/chats\/([^/]+)(?:\/([\w-]+))?$/.exec(path) ?? [];
    const chat = this.chats.find((item) => item.id === id);
    if (!chat) return undefined;
    if (!verb) return this.shown(chat);
    if (verb === 'archive-check') return this.archiveCheck;
    if (verb === 'archive') {
      this.agreed = body ? (JSON.parse(body) as ArchiveRequest) : undefined;
      return this.archive(chat, query);
    }
    if (verb === 'archive-idle' && !this.old)
      return this.archiveIdle(chat, JSON.parse(body ?? '{}') as IdleArchiveRequest);
    if (verb === 'discard') {
      this.chats = this.chats.filter((item) => item !== chat);
      return {};
    }
    return undefined;
  }

  /** A session carries when its side chat last changed. */
  private shown = (chat: Chat): Chat => {
    const side = this.chats.find((item) => item.id === chat.sideChatId);
    return side && !this.old ? { ...chat, sideChatUpdatedAt: side.updatedAt } : chat;
  };

  /** As the worker does it: only an idle session that is still what the phone saw. */
  private archiveIdle(chat: Chat, seen: IdleArchiveRequest): unknown {
    const side = this.chats.find((item) => item.id === chat.sideChatId);
    const now: IdleArchiveRequest = {
      expectedUpdatedAt: chat.updatedAt,
      sideChat: side ? { id: side.id, updatedAt: side.updatedAt } : null,
      keepWorktree: chat.worktreePath ?? null,
    };
    const busy = chat.displayStatus !== 'idle' || chat.sideChatRunning || chat.sideChatWaiting;
    if (busy || JSON.stringify(seen) !== JSON.stringify(now)) throw new Refused('The session changed.');
    return this.archive(chat, new URLSearchParams());
  }

  /** A side chat is deleted for good. */
  private archive(chat: Chat, query: URLSearchParams): unknown {
    if (this.refusal) throw new Refused(this.refusal);
    if (chat.displayStatus === 'working') this.stopped.push(chat.id);
    this.chats = this.chats.filter((item) => item.id !== chat.sideChatId);
    chat.status = 'archived';
    return { worktree: query.get('deleteWorktree') === 'true' ? this.removal : null };
  }

  private launchRoute(method: string, action: string, name?: string, body?: string): unknown {
    if (this.refusal) throw new Refused(this.refusal);
    const every = Object.entries(this.launches);
    if (action === 'status')
      return {
        statuses: Object.fromEntries(every.map(([key, { status }]) => [key, status])),
        tunnelUrls: {},
        effectivePath: this.folder,
        outputBuffer: Object.fromEntries(every.map(([key, { output }]) => [key, output])),
      };
    const launch = this.launches[name ?? ''];
    if (action !== 'terminal' || launch?.status !== 'running') throw new Refused('The launch has stopped.');
    if (method === 'GET') return launch.run;
    const { run, data } = JSON.parse(body ?? '{}') as { run: string; data: string };
    if (run !== launch.run) throw new Refused('This run has ended.');
    this.typed.push(`${run}: ${data}`);
    return {};
  }

  start(name: string, run: string): void {
    this.launches[name] = { status: 'starting', run, output: [] };
    this.launchEvent({ type: 'launch.status', name, status: 'starting' });
    this.setLaunch(name, 'running');
  }
  setLaunch(name: string, status: string): void {
    this.launches[name]!.status = status;
    this.launchEvent({ type: 'launch.status', name, status });
  }
  print(name: string, ...chunks: string[]): void {
    for (const data of chunks) {
      const { output } = this.launches[name]!;
      output.push({ stream: 'stdout', data });
      if (output.length > BUFFER_CAP) output.shift();
      this.launchEvent({ type: 'launch.output', name, stream: 'stdout', data });
    }
  }
  private launchEvent(event: object): void {
    this.send({ projectId: 'garden', effectivePath: this.folder, ...event } as unknown as DaemonEvent);
  }

  /** The worker's own change: it stores it and tells everyone connected. */
  update(change: Partial<Chat> & { id: string }): void {
    this.chats = this.chats.map((item) => (item.id === change.id ? { ...item, ...change } : item));
    const chat = this.shown(this.chats.find(({ id }) => id === change.id)!);
    this.send({ type: 'chat.updated', chat } as DaemonEvent);
  }
  send(event: object): void {
    const frame = JSON.stringify(event);
    if (this.late && this.sockets.size > 0) this.late.push(frame);
    else this.sockets.forEach((socket) => socket.onmessage?.({ data: frame }));
  }
  deliverLate(): void {
    const frames = this.late ?? [];
    this.late = undefined;
    for (const data of frames) this.sockets.forEach((socket) => socket.onmessage?.({ data }));
  }
  dropSockets(): void {
    [...this.sockets].forEach((socket) => socket.close());
  }
}

let paired: FakeWorker[] = [];

export class WorkerSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 3;
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  private readonly worker: FakeWorker;

  constructor(url: string) {
    this.worker = workerAt(url);
    queueMicrotask(() => {
      if (this.readyState !== 0) return;
      if (!this.worker.online) return this.close();
      this.readyState = 1;
      this.worker.sockets.add(this);
      this.onopen?.();
    });
  }
  send(data: string): void {
    const { type, chatId } = JSON.parse(data) as { type: string; chatId: string };
    if (type === 'subscribe') queueMicrotask(() => this.worker.send({ type: 'subscribe:ack', chatId }));
  }
  close(): void {
    this.readyState = 3;
    this.worker.sockets.delete(this);
    this.onclose?.();
  }
}

function workerAt(url: string): FakeWorker {
  const { host } = new URL(url);
  return paired.find(({ id }) => host === `${id}.example`)!;
}

/** Pairs the phone with these workers and uses the first. The caller undoes it with `vi.unstubAllGlobals()`. */
export function pairWith(...workers: FakeWorker[]): void {
  paired = workers;
  vi.stubGlobal('WebSocket', WorkerSocket);
  vi.stubGlobal('fetch', async (href: string, init?: { method?: string; body?: string }) => {
    const { status, body } = await workerAt(href).answer(init?.method ?? 'GET', href, init?.body);
    return { ok: status < 400, status, json: async () => body };
  });
  useServersStore.setState({
    servers: workers.map(({ id }) => ({ id, label: id, host: `https://${id}.example`, pairedAt: 0 })),
    activeId: workers[0]!.id,
    disconnected: [],
    status: {},
  });
}

export function workerChat(id: string, change: Partial<Chat> = {}): Chat {
  const at = '2026-12-01T10:00:00.000Z';
  const base = { id, title: id, projectId: 'garden', adapterId: 'claude', status: 'active', displayStatus: 'idle' };
  return { ...base, createdAt: at, updatedAt: at, ...change } as Chat;
}
