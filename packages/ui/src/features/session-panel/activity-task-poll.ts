import type { BackgroundActivityTask, BackgroundTask } from '@qlan-ro/mainframe-types';
import { listBackgroundTasks } from '@/lib/api/background-tasks';
import { errorMessage } from '@/lib/error-message';

type LiveTasks = Readonly<Record<string, BackgroundActivityTask>> | undefined;
export type ActivityTaskSnapshot = {
  chatId: string;
  tasks?: BackgroundTask[];
  liveTasks?: LiveTasks;
  error: string | null;
};
type Listener = (snapshot: ActivityTaskSnapshot) => void;

const polls = new Map<string, ActivityTaskPoll>();

class ActivityTaskPoll {
  private readonly listeners = new Set<Listener>();
  private readonly controller = new AbortController();
  private snapshot: ActivityTaskSnapshot;
  private liveTasks: LiveTasks;
  private delegated = false;
  private initialized = false;
  private refreshing = false;
  private liveRevision = 0;
  private pendingStart = false;
  private retryDelay = 0;
  private timer?: ReturnType<typeof setTimeout>;

  constructor(private readonly chatId: string) {
    this.snapshot = { chatId, error: null };
  }

  subscribe(listener: Listener) {
    this.listeners.add(listener);
    listener(this.snapshot);
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size > 0) return;
      this.controller.abort();
      clearTimeout(this.timer);
      polls.delete(this.chatId);
    };
  }

  update(liveTasks: LiveTasks, delegated: boolean) {
    const changed = !this.initialized || this.liveTasks !== liveTasks;
    this.initialized = true;
    this.liveTasks = liveTasks;
    this.delegated = delegated;
    if (changed) {
      this.liveRevision += 1;
      this.pendingStart ||= Object.keys(liveTasks ?? {}).length > 0;
      if (!this.refreshing) void this.refresh();
    } else if (!this.refreshing) {
      this.schedule();
    }
  }

  /** Reads again after a failure. The error goes at once, so the retry shows. */
  retry() {
    if (this.refreshing) return;
    this.snapshot = { ...this.snapshot, error: null };
    for (const listener of this.listeners) listener(this.snapshot);
    void this.refresh();
  }

  private schedule() {
    clearTimeout(this.timer);
    const running = this.snapshot.tasks?.some((task) => task.status === 'running');
    const retry = this.retryDelay > 0 && (this.pendingStart || Object.keys(this.liveTasks ?? {}).length > 0);
    if (running || retry || this.delegated) {
      this.timer = setTimeout(() => void this.refresh(), this.retryDelay || 5000);
    }
  }

  private async refresh() {
    clearTimeout(this.timer);
    this.refreshing = true;
    const revision = this.liveRevision;
    const liveTasks = this.liveTasks;
    try {
      const tasks = await listBackgroundTasks(this.chatId, this.controller.signal);
      if (revision === this.liveRevision) {
        this.snapshot = { chatId: this.chatId, tasks, liveTasks, error: null };
        this.pendingStart = false;
        this.retryDelay = 0;
      }
    } catch (error) {
      if (revision === this.liveRevision) {
        this.snapshot = { ...this.snapshot, error: errorMessage(error) };
        this.retryDelay = Math.min(5000, Math.max(1000, this.retryDelay * 2));
      }
    }
    this.refreshing = false;
    if (this.controller.signal.aborted) return;
    if (revision !== this.liveRevision) {
      void this.refresh();
      return;
    }
    for (const listener of this.listeners) listener(this.snapshot);
    this.schedule();
  }
}

export function subscribeActivityTasks(chatId: string, listener: Listener) {
  let poll = polls.get(chatId);
  if (!poll) {
    poll = new ActivityTaskPoll(chatId);
    polls.set(chatId, poll);
  }
  return poll.subscribe(listener);
}

export function retryActivityTasks(chatId: string) {
  polls.get(chatId)?.retry();
}

export function updateActivityTasks(chatId: string, liveTasks: LiveTasks, delegated: boolean) {
  polls.get(chatId)?.update(liveTasks, delegated);
}
