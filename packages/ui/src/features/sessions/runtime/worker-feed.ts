/**
 * Keeps one worker's entry in the index current while another worker is active.
 * Its event stream says when something changed; a slow refresh catches what the
 * stream missed. A worker that doesn't answer is asked less and less often.
 */
import { NO_PROJECT } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { isSideChat, sessionListNeedsReload } from '@qlan-ro/mainframe-client-core/side-band/session-events';
import type { Chat, DaemonEvent, Project } from '@qlan-ro/mainframe-types';
import { openWorkerEvents, type WorkerEvents } from '@/lib/daemon/worker-events';
import { isDraftSessionId } from '@/store/layout-persist';
import { tellAttention } from '../../banners/raise-banner';
import { recentIds } from '../../recent-chats/recent-chats';
import { takeProjectChoices } from '../../projects/project-choices';
import { workerApi, type WorkerApi } from '../../projects/placement/worker-client';
import { chatToSessionItem } from '../view-model/chat-to-thread-custom';
import { isReplaced, withoutTaskChats } from '../view-model/task-chats';
import { sessionStatus } from '../view-model/session-status';
import {
  botsIn,
  byId,
  markOffline,
  patchWorkerItem,
  recordWorker,
  useWorkerSessions,
  type WorkerBots,
} from './worker-sessions';

const RECENT = 200;
const COALESCE_MS = 1500;
/** No event says that a bot changed, so every project's bots are read this often. */
const ALL_MS = 60_000;
const WITHOUT_EVENTS_MS = 30_000;
const RETRY_MS = 5000;
const RETRY_MAX_MS = 60_000;
/** How many projects' bots are read at once. */
const AT_ONCE = 6;

/** Outlives a remount: moving between workers must not restart the wait of one that is offline. */
const retries = new Map<string, { count: number; at: number }>();

function failed(workerId: string): void {
  const count = (retries.get(workerId)?.count ?? 0) + 1;
  retries.set(workerId, { count, at: Date.now() + Math.min(RETRY_MS * 2 ** (count - 1), RETRY_MAX_MS) });
}

export const resetWorkerRetries = () => retries.clear();

const isListed = (chat: Chat) => chat.automationRunId == null && !isSideChat(chat);

function listed(chats: readonly Chat[]) {
  const own = chats.filter(isListed).map(chatToSessionItem);
  return withoutTaskChats(own).filter((item) => item.status === 'regular');
}

class WorkerFeed {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private due = 0;
  private events: WorkerEvents | undefined;
  /** Every chat the last read returned, listed or not. */
  private known: ReadonlySet<string> | undefined;
  /** When every project's bots were last read. 0 has the next read do it. */
  private allReadAt = 0;
  private reading = false;
  private stale = false;
  private stopped = false;

  constructor(private readonly workerId: string) {
    void this.refresh();
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.timer);
    this.events?.close();
  }

  private plan(delay: number): void {
    clearTimeout(this.timer);
    this.due = Date.now() + delay;
    if (!this.stopped) this.timer = setTimeout(() => void this.refresh(), delay);
  }

  private async refresh(): Promise<void> {
    if (this.stopped || this.reading) return;
    const wait = (retries.get(this.workerId)?.at ?? 0) - Date.now();
    if (wait > 0) return this.plan(wait);
    this.reading = true;
    this.stale = false;
    try {
      await this.read();
      retries.delete(this.workerId);
    } catch {
      if (!this.stopped) this.lose();
    }
    this.reading = false;
    const retry = retries.get(this.workerId);
    if (retry) this.plan(retry.at - Date.now());
    else if (this.stale) this.plan(COALESCE_MS);
    else {
      const allDue = Math.max(COALESCE_MS, this.allReadAt + ALL_MS - Date.now());
      this.plan(this.events?.connected ? allDue : Math.min(allDue, WITHOUT_EVENTS_MS));
    }
  }

  private stored = () => useWorkerSessions.getState().workers[this.workerId];

  private async read(): Promise<void> {
    const api = await workerApi(this.workerId);
    const asked = performance.now();
    const projects = await api.projects();
    if (this.stopped) return;
    const before = this.stored();
    const had = new Set(before?.projects.map(({ id }) => id));
    const all = Date.now() - this.allReadAt >= ALL_MS || projects.some(({ id }) => !had.has(id));
    if (all) this.allReadAt = Date.now();
    const bots = await this.readBots(api, projects, all, before?.bots);
    if (this.stopped) return;
    // Last: the lists of bots take a while, and sessions change meanwhile.
    const kept = recentIds(this.workerId).filter((id) => !isDraftSessionId(id));
    const chats = await api.sessions.list(RECENT, kept);
    if (this.stopped) return;
    if (!all && chats.some(({ id }) => !this.known?.has(id))) {
      // It may be the chat of a bot whose list was not read.
      this.allReadAt = 0;
      return this.read();
    }
    this.known = new Set(chats.map((chat) => chat.id));
    takeProjectChoices(this.workerId, projects, asked);
    recordWorker(this.workerId, { items: listed(chats), projects, bots: this.unlessChanged(bots, before?.bots) });
    this.listen(api);
  }

  private listen(api: WorkerApi): void {
    if (this.events?.connected) return;
    this.events?.close();
    this.events = openWorkerEvents(api.endpoint, {
      onOpen: this.reload,
      onEvent: this.onEvent,
      onLost: () => void this.refresh(),
    });
  }

  /** Those without a project, and with `all` those of every project. A list that isn't or can't be read stays as it was. */
  private async readBots(api: WorkerApi, projects: readonly Project[], all: boolean, before: WorkerBots = {}) {
    const kept = (id: string) => Object.values(before).filter((bot) => bot.projectId === id);
    const read = (id: string) =>
      api.directory(id).then(
        (directory) => botsIn(id, directory),
        () => kept(id),
      );
    const bots = all ? [] : projects.flatMap(({ id }) => kept(id));
    const ids = [...(all ? projects.map(({ id }) => id) : []), NO_PROJECT];
    for (let start = 0; start < ids.length && !this.stopped; start += AT_ONCE)
      bots.push(...(await Promise.all(ids.slice(start, start + AT_ONCE).map(read))).flat());
    return byId(bots);
  }

  private unlessChanged(read: WorkerBots, before: WorkerBots | undefined): WorkerBots {
    const now = this.stored()?.bots;
    if (!now || now === before) return read;
    // A bot was changed here meanwhile, which these lists may not know yet.
    this.stale = true;
    this.allReadAt = 0;
    return now;
  }

  private lose(): void {
    this.events?.close();
    this.events = undefined;
    this.allReadAt = 0;
    failed(this.workerId);
    markOffline(this.workerId);
  }

  private onEvent = (event: DaemonEvent) => {
    if (event.type === 'chat.notification' && event.kind === 'attention_request')
      void tellAttention(this.workerId, event.chatId, event.title, event.body);
    if (event.type === 'project.changed') return this.reload();
    if (!sessionListNeedsReload(event)) return;
    if ('chat' in event && isListed(event.chat) && !this.known?.has(event.chat.id)) this.allReadAt = 0;
    if (event.type !== 'chat.updated' || !this.known?.has(event.chat.id)) return this.reload();
    this.patch(event.chat);
    // The read under way may be older than this.
    if (this.reading) this.stale = true;
  };

  private reload = () => {
    if (this.reading) this.stale = true;
    else if (this.due > Date.now() + COALESCE_MS) this.plan(COALESCE_MS);
  };

  private patch(chat: Chat): void {
    const next = chatToSessionItem(chat);
    const shown = next.status === 'regular' && !isReplaced(next.custom);
    const waits = sessionStatus(next.custom) === 'needs-you';
    const items = useWorkerSessions.getState().workers[this.workerId]?.items ?? [];
    const asker = items.find(({ id }) => id === next.custom.askedByChatId);
    if (shown && asker && !waits && !items.some(({ id }) => id === chat.id)) return this.reload();
    const shownWhereAsked = waits && asker?.custom.delegatedWaiting;
    patchWorkerItem(this.workerId, chat.id, () => (shown && !shownWhereAsked ? next : null));
  }
}

export function followWorker(workerId: string): () => void {
  const feed = new WorkerFeed(workerId);
  return () => feed.stop();
}
