/**
 * Keeps one worker's entry in the index current while another worker is active.
 * Its event stream says when something changed; a slow refresh catches what the
 * stream missed. A worker that doesn't answer is asked less and less often.
 */
import { NO_PROJECT } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { isSideChat, sessionListNeedsReload } from '@qlan-ro/mainframe-client-core/side-band/session-events';
import type { Chat, DaemonEvent } from '@qlan-ro/mainframe-types';
import { openWorkerEvents, type WorkerEvents } from '@/lib/daemon/worker-events';
import { isDraftSessionId } from '@/store/layout-persist';
import { tellAttention } from '../../banners/raise-banner';
import { recentIds } from '../../recent-chats/recent-chats';
import { takeProjectChoices } from '../../projects/project-choices';
import { workerApi, type WorkerApi } from '../../projects/placement/worker-client';
import { chatToSessionItem } from '../view-model/chat-to-thread-custom';
import { isReplaced, withoutTaskChats } from '../view-model/task-chats';
import { sessionStatus } from '../view-model/session-status';
import { markOffline, patchWorkerItem, recordWorker, useWorkerSessions, type WorkerBot } from './worker-sessions';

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
    [...projectIds, NO_PROJECT].map((id) =>
      api.directory(id).then(
        ({ bots }) => bots,
        () => [],
      ),
    ),
  );
  return Object.fromEntries(
    lists
      .flat()
      .flatMap(({ chatId, removedAt, name, coordinator, face }) =>
        chatId && !removedAt ? [[chatId, { name, coordinator, face }]] : [],
      ),
  );
}

function listed(chats: readonly Chat[]) {
  const own = chats.filter((chat) => chat.automationRunId == null && !isSideChat(chat)).map(chatToSessionItem);
  return withoutTaskChats(own).filter((item) => item.status === 'regular');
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
    this.known = new Set(chats.map((chat) => chat.id));
    const items = listed(chats);
    takeProjectChoices(this.workerId, projects, asked);
    recordWorker(this.workerId, { items, projects, bots: this.bots });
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
    if (event.type === 'chat.notification' && event.kind === 'attention_request')
      void tellAttention(this.workerId, event.chatId, event.title, event.body);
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
