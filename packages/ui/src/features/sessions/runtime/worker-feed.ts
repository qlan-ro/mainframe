/**
 * Keeps one worker's entry in the index current while another worker is active.
 * Its event stream says when something changed; a slow refresh catches what the
 * stream missed. A worker that doesn't answer is asked less and less often.
 */
import { MY_WORK } from '@qlan-ro/mainframe-client-core/api/project-bots';
import {
  isSideChat,
  sessionAttentionId,
  sessionListNeedsReload,
} from '@qlan-ro/mainframe-client-core/side-band/session-events';
import { becameUnread } from '@qlan-ro/mainframe-client-core/sessions/view-model/session-unread';
import type { Chat, DaemonEvent } from '@qlan-ro/mainframe-types';
import { openWorkerEvents, type WorkerEvents } from '@/lib/daemon/worker-events';
import { getHost } from '@/lib/host';
import { isDraftSessionId } from '@/store/layout-persist';
import { recentIds } from '../../recent-chats/recent-chats';
import { attentionSession } from '../../projects/consults/consult-chats';
import { takeProjectChoices } from '../../projects/project-choices';
import { workerApi, type WorkerApi } from '../../projects/placement/worker-client';
import { chatToSessionItem, type SessionItem } from '../view-model/chat-to-thread-custom';
import { isReplaced, withoutTaskChats } from '../view-model/task-chats';
import {
  markOffline,
  markWorkerUnread,
  patchWorkerItem,
  recordWorker,
  useWorkerSessions,
  type WorkerBot,
} from './worker-sessions';

const RECENT = 200;
const COALESCE_MS = 1500;
const WITH_EVENTS_MS = 60_000;
const WITHOUT_EVENTS_MS = 30_000;
const RETRY_MS = 5000;
const RETRY_MAX_MS = 60_000;

/** Outlives a remount: moving between workers must not restart the wait of one that is offline. */
const retries = new Map<string, { count: number; at: number }>();

function failed(workerId: string): void {
  const count = (retries.get(workerId)?.count ?? 0) + 1;
  retries.set(workerId, { count, at: Date.now() + Math.min(RETRY_MS * 2 ** (count - 1), RETRY_MAX_MS) });
}

export const resetWorkerRetries = () => retries.clear();

/** Project bots by their chat. A worker too old to have bots has none. */
async function botsOf(api: WorkerApi, projectIds: string[]): Promise<Record<string, WorkerBot>> {
  const lists = await Promise.all(
    [...projectIds, MY_WORK].map((id) =>
      api.directory(id).then(
        ({ bots }) => bots,
        () => [],
      ),
    ),
  );
  return Object.fromEntries(
    lists
      .flat()
      .flatMap(({ chatId, removedAt, name, coordinator }) =>
        chatId && !removedAt ? [[chatId, { name, coordinator }]] : [],
      ),
  );
}

function listed(chats: readonly Chat[]) {
  const own = chats.filter((chat) => chat.automationRunId == null && !isSideChat(chat)).map(chatToSessionItem);
  return withoutTaskChats(own).filter((item) => item.status === 'regular');
}

function raiseBanner({ title, body }: { title: string; body: string }): void {
  getHost()
    .notify(title, body)
    .catch((error: unknown) => console.warn('[sessions/worker-feed] notify failed', error));
}

/** Marks the sessions whose events were lost between the two lists. */
function markMissed(workerId: string, before: readonly SessionItem[], now: readonly SessionItem[]): void {
  const held = new Map(before.map((item) => [item.id, item.custom]));
  for (const { id, custom } of now) {
    const was = held.get(id);
    const attention = was && becameUnread(was, custom) && attentionSession(workerId, id);
    if (attention) markWorkerUnread(workerId, attention);
  }
}

class WorkerFeed {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private due = 0;
  private events: WorkerEvents | undefined;
  /** Every chat the last read returned, listed or not. */
  private known: ReadonlySet<string> = new Set();
  private bots: Record<string, WorkerBot> | undefined;
  private reading = false;
  private stale = false;
  private readAt = 0;
  private stopped = false;

  constructor(private readonly workerId: string) {
    document.addEventListener('visibilitychange', this.onVisible);
    void this.refresh();
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.timer);
    this.events?.close();
    document.removeEventListener('visibilitychange', this.onVisible);
  }

  private onVisible = () => this.plan(Math.max(0, this.readAt + RETRY_MS - Date.now()));

  private plan(delay: number): void {
    clearTimeout(this.timer);
    this.due = Date.now() + delay;
    if (!this.stopped && !document.hidden) this.timer = setTimeout(() => void this.refresh(), delay);
  }

  private async refresh(): Promise<void> {
    if (this.stopped || this.reading || document.hidden) return;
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
    this.readAt = Date.now();
    const retry = retries.get(this.workerId);
    if (retry) this.plan(retry.at - Date.now());
    else if (this.stale) this.plan(COALESCE_MS);
    else this.plan(this.events?.connected ? WITH_EVENTS_MS : WITHOUT_EVENTS_MS);
  }

  private async read(): Promise<void> {
    const api = await workerApi(this.workerId);
    const kept = recentIds(this.workerId).filter((id) => !isDraftSessionId(id));
    const asked = performance.now();
    const [chats, projects] = await Promise.all([api.sessions.list(RECENT, kept), api.projects()]);
    if (this.stopped) return;
    if (!this.bots || chats.some((chat) => !this.known.has(chat.id)))
      this.bots = await botsOf(
        api,
        projects.map(({ id }) => id),
      );
    if (this.stopped) return;
    const seen = this.known;
    this.known = new Set(chats.map((chat) => chat.id));
    const items = listed(chats);
    takeProjectChoices(this.workerId, projects, asked);
    const held = useWorkerSessions.getState().workers[this.workerId];
    const unread = held?.unread ?? [];
    const ids = new Set(items.map((item) => item.id));
    recordWorker(this.workerId, { items, projects, bots: this.bots, unread: unread.filter((id) => ids.has(id)) });
    // Also while the stream is open: one that died in a sleeping laptop still says it is.
    const before = held?.items.filter(({ id }) => seen.has(id)) ?? [];
    markMissed(this.workerId, before, items);
    if (this.events?.connected) return;
    this.events?.close();
    this.events = openWorkerEvents(api.endpoint, {
      onOpen: this.reload,
      onEvent: this.onEvent,
      onLost: () => void this.refresh(),
    });
  }

  private lose(): void {
    this.events?.close();
    this.events = undefined;
    failed(this.workerId);
    markOffline(this.workerId);
  }

  private onEvent = (event: DaemonEvent) => {
    const chatId = sessionAttentionId(event, () => false);
    const attention = chatId && attentionSession(this.workerId, chatId);
    if (attention) markWorkerUnread(this.workerId, attention);
    if (event.type === 'chat.notification' && event.kind === 'attention_request') raiseBanner(event);
    if (event.type === 'project.changed') return this.reload();
    if (!sessionListNeedsReload(event)) return;
    if (event.type !== 'chat.updated' || !this.known.has(event.chat.id)) return this.reload();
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
    patchWorkerItem(this.workerId, chat.id, () =>
      next.status === 'regular' && !isReplaced(next.custom) ? next : null,
    );
  }
}

export function followWorker(workerId: string): () => void {
  const feed = new WorkerFeed(workerId);
  return () => feed.stop();
}
