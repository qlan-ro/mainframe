import type { BackgroundActivityTask, BackgroundTask } from '@qlan-ro/mainframe-types';
import { listBackgroundTasks } from '@/lib/api/background-tasks';
import { errorMessage } from '@/lib/error-message';

type LiveTasks = Readonly<Record<string, BackgroundActivityTask>> | undefined;
type Snapshot = { chatId: string; tasks?: BackgroundTask[]; error: string | null };
type Listener = (snapshot: Snapshot) => void;

const polls = new Map<string, ActivityTaskPoll>();

class ActivityTaskPoll {
  private readonly listeners = new Set<Listener>();
  private readonly controller = new AbortController();
  private snapshot: Snapshot;
  private liveTasks: LiveTasks;
  private delegated = false;
  private initialized = false;
  private refreshing = false;
  private refreshAgain = false;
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
      if (this.refreshing) this.refreshAgain = true;
      else void this.refresh();
    } else if (!this.refreshing) {
      this.schedule();
    }
  }

  private schedule() {
    clearTimeout(this.timer);
    const running =
      this.snapshot.tasks?.some((task) => task.status === 'running') ?? Object.keys(this.liveTasks ?? {}).length > 0;
    if (running || this.delegated) {
      this.timer = setTimeout(() => void this.refresh(), 5000);
    }
  }

  private async refresh() {
    clearTimeout(this.timer);
    this.refreshing = true;
    try {
      const tasks = await listBackgroundTasks(this.chatId, this.controller.signal);
      this.snapshot = { chatId: this.chatId, tasks, error: null };
    } catch (error) {
      this.snapshot = { ...this.snapshot, error: errorMessage(error) };
    }
    this.refreshing = false;
    if (this.controller.signal.aborted) return;
    if (this.refreshAgain) {
      this.refreshAgain = false;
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

export function updateActivityTasks(chatId: string, liveTasks: LiveTasks, delegated: boolean) {
  polls.get(chatId)?.update(liveTasks, delegated);
}
