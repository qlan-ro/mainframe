import { NO_PROJECT } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { GENERAL_DEFAULTS } from '@qlan-ro/mainframe-types';
import type { Chat, DaemonEvent, IdleArchiveRequest, Project, ProjectBot } from '@qlan-ro/mainframe-types';

/** What a socket of the window looks like to the worker behind it. */
export interface WorkerSocket {
  onmessage: ((event: { data: string }) => void) | null;
  close(): void;
}

type Pushed = Partial<Chat> & { id: string };

export class FakeWorker {
  online = true;
  old = false;
  projects: Project[] = [];
  chats: Chat[] = [];
  /** In every project, unless `botsIn` lists the ones of that project. */
  bots: ProjectBot[] = [];
  botsIn: Record<string, ProjectBot[]> = {};
  general = GENERAL_DEFAULTS;
  /** Every change asked of it, as `METHOD path body`. */
  changes: string[] = [];
  reads = 0;
  sockets = new Set<WorkerSocket>();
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
    const [, place, talkingTo] = /^\/api\/projects\/([^/]+)\/bots(?:\/([^/]+)\/conversation)?$/.exec(path) ?? [];
    if (place && talkingTo) return this.talk(place, talkingTo);
    if (place) return { bots: this.botsIn[place] ?? this.bots, instructions: '' };
    if (path === '/api/tags') return [];
    if (path === '/api/settings/general') return this.general;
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
  /** The bot's one chat, started when it has none. */
  private talk(place: string, id: string): Chat | undefined {
    const bot = (this.botsIn[place] ?? this.bots).find((b) => b.id === id);
    // An archived chat is over, and its bot starts another.
    if (bot && !this.chats.some((c) => c.id === bot.chatId && c.status !== 'archived')) {
      bot.chatId = `talk-${id}`;
      const at = new Date().toISOString();
      const chat = { id: bot.chatId, title: bot.name, projectId: place, noProject: place === NO_PROJECT };
      this.chats = [...this.chats, { ...chat, status: 'active', createdAt: at, updatedAt: at } as Chat];
    }
    return this.chats.find((c) => c.id === bot?.chatId);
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
