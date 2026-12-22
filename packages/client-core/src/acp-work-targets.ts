/**
 * What one facade connection may stop item by item, read from the updates the daemon sent on it:
 * each terminal, tool call and child session that advertises `capabilities.cancel`, with the
 * session that reports it, and the subagent launch that names each child. A task matches by the
 * standard fields first, a shell's terminal id or the child its launch names, and otherwise by
 * the task the daemon marks on an item, as on a child whose launch a resume never sent. A target
 * is current while its item runs and still advertises `cancel`. A resume, detach, close or delete
 * of its root drops it, and so does a new connection, since the daemon announces every item again
 * on the next.
 */
import {
  BACKGROUND_TASK_META_KEY,
  MAINFRAME_META_NAMESPACE,
  type BackgroundWorkKind,
  type SessionState,
  type SessionUpdate,
  type SessionUpdateOf,
  type ToolCallContent,
} from '@qlan-ro/mainframe-types';

export type WorkTarget =
  | { readonly type: 'terminal'; readonly sessionId: string; readonly terminalId: string }
  | { readonly type: 'tool_call'; readonly sessionId: string; readonly toolCallId: string }
  | { readonly type: 'subagent'; readonly sessionId: string };

/** Stopped by a cancel, ended on its own first, or no longer observable here. */
export type WorkEnd = 'stopped' | 'ended' | 'unconfirmed';

/** A task as the daemon's task list names it. */
export interface WorkTask {
  readonly id: string;
  readonly kind: BackgroundWorkKind;
  readonly toolUseId?: string;
}

interface Item {
  readonly root: string;
  readonly target: WorkTarget;
  cancel: boolean;
  taskId?: string;
  idle?: boolean;
}

type Meta = Record<string, unknown> | null | undefined;

const FINAL = ['completed', 'failed', 'cancelled'];
const pair = (first: string, second: string) => `${first}\u0000${second}`;

/** One key per item: a child by its session, a terminal or tool call by the session reporting it. */
function workTargetKey(target: WorkTarget): string {
  if (target.type === 'subagent') return pair('subagent', target.sessionId);
  const id = target.type === 'terminal' ? target.terminalId : target.toolCallId;
  return pair(target.type, pair(target.sessionId, id));
}

function namespace(meta: Meta): Record<string, unknown> | undefined {
  const value = meta?.[MAINFRAME_META_NAMESPACE];
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : undefined;
}

/** A `_meta` patch replaces the namespace whole: absent leaves the marker, anything else restates it. */
function markedTask(meta: Meta): string | null | undefined {
  if (meta === undefined || (meta !== null && !(MAINFRAME_META_NAMESPACE in meta))) return undefined;
  const marker = namespace(meta)?.[BACKGROUND_TASK_META_KEY] as { taskId?: unknown } | undefined;
  return typeof marker?.taskId === 'string' ? marker.taskId : null;
}

/** Mainframe says how a shell ended; a plain exit says only that it did. */
function terminalEnd(exit: NonNullable<SessionUpdateOf<'terminal_update'>['exitStatus']>): WorkEnd {
  return namespace(exit._meta)?.status === 'stopped' ? 'stopped' : 'ended';
}

const cancelOf = (capabilities: { cancel?: unknown } | null | undefined): boolean | undefined =>
  capabilities === undefined ? undefined : capabilities?.cancel != null;

export class AcpWorkTargets {
  private readonly items = new Map<string, Item>();
  /** The chat and a subagent launch's `sourceToolCallId` → that launch call. */
  private readonly launches = new Map<string, { root: string; call: string }>();
  /** A launch call → the child its `session` content names. */
  private readonly launched = new Map<string, { root: string; child: string }>();
  private readonly waiters = new Map<string, Set<(end: WorkEnd) => void>>();
  private readonly listeners = new Set<() => void>();
  private revision = 0;

  constructor(private readonly rootOf: (sessionId: string) => string) {}

  /** Changes whenever a target appears, goes or stops advertising `cancel`. */
  get version(): number {
    return this.revision;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  observe(sessionId: string, update: SessionUpdate): void {
    switch (update.sessionUpdate) {
      case 'terminal_update':
        return this.terminal(sessionId, update);
      case 'tool_call_update':
        return this.call(sessionId, update);
      case 'tool_call_content_chunk':
        return this.link(sessionId, update.toolCallId, update.content ? [update.content] : []);
      case 'subagent_update':
        return this.child(sessionId, update);
      case 'state_update':
        return this.childState(sessionId, update);
      default:
    }
  }

  /** The item to stop for `task` of the chat `root`, only as this connection was told of it. */
  targetFor(root: string, task: WorkTask): WorkTarget | undefined {
    const mine = [...this.items.values()].filter((item) => item.root === root && item.cancel && !item.idle);
    return this.named(root, task, mine) ?? mine.find((item) => item.taskId === task.id)?.target;
  }

  private named(root: string, task: WorkTask, mine: Item[]): WorkTarget | undefined {
    const terminal = (item: Item) => item.target.type === 'terminal' && item.target.terminalId === task.id;
    if (task.kind === 'bash') return mine.find(terminal)?.target;
    if (task.kind !== 'agent' || !task.toolUseId) return undefined;
    const launch = this.launches.get(pair(root, task.toolUseId));
    const child = launch && this.launched.get(launch.call)?.child;
    return mine.find((item) => item.target.type === 'subagent' && item.target.sessionId === child)?.target;
  }

  /** The item still runs and advertises `cancel`, and its root has not left this connection. */
  current(target: WorkTarget): boolean {
    const item = this.items.get(workTargetKey(target));
    return item?.cancel === true && item.idle !== true;
  }

  /** Calls `listener` once: how the item ended, or that it can no longer be observed here. */
  onEnd(target: WorkTarget, listener: (end: WorkEnd) => void): () => void {
    const key = workTargetKey(target);
    const set = this.waiters.get(key) ?? new Set();
    this.waiters.set(key, set);
    set.add(listener);
    return () => set.delete(listener);
  }

  /** The root is no longer active here; a resume announces its items again. */
  forget(root: string): void {
    for (const [key, item] of this.items) {
      if (item.root !== root) continue;
      this.items.delete(key);
      this.settle(key, 'unconfirmed');
    }
    for (const [key, launch] of this.launches) if (launch.root === root) this.launches.delete(key);
    for (const [key, link] of this.launched) if (link.root === root) this.launched.delete(key);
    this.changed();
  }

  /** A new connection, or none: nothing announced on the last one can be stopped. */
  reset(): void {
    this.items.clear();
    this.launches.clear();
    this.launched.clear();
    for (const key of [...this.waiters.keys()]) this.settle(key, 'unconfirmed');
    this.changed();
  }

  private terminal(session: string, update: SessionUpdateOf<'terminal_update'>): void {
    const target: WorkTarget = { type: 'terminal', sessionId: session, terminalId: update.terminalId };
    if (update.exitStatus) return this.end(target, terminalEnd(update.exitStatus));
    this.patch(target, session, { cancel: cancelOf(update.capabilities) });
  }

  private call(session: string, update: SessionUpdateOf<'tool_call_update'>): void {
    const target: WorkTarget = { type: 'tool_call', sessionId: session, toolCallId: update.toolCallId };
    this.noteLaunch(session, update.toolCallId, update._meta);
    if (update.content) this.link(session, update.toolCallId, update.content);
    if (update.status && FINAL.includes(update.status)) {
      return this.end(target, update.status === 'cancelled' ? 'stopped' : 'ended');
    }
    this.patch(target, session, { cancel: cancelOf(update.capabilities), taskId: markedTask(update._meta) });
  }

  /** A launch keeps naming its child: every later replacement of its content repeats it. */
  private link(session: string, toolCallId: string, content: readonly ToolCallContent[]): void {
    const child = content.find((entry) => entry.type === 'session');
    if (child?.type !== 'session') return;
    this.launched.set(pair(session, toolCallId), { root: this.rootOf(session), child: child.sessionId });
    this.changed();
  }

  private noteLaunch(session: string, toolCallId: string, meta: Meta): void {
    const mainframe = namespace(meta);
    const source = mainframe?.sourceToolCallId;
    if (mainframe?.subagent !== true || typeof source !== 'string') return;
    const root = this.rootOf(session);
    this.launches.set(pair(root, source), { root, call: pair(session, toolCallId) });
  }

  private child(parent: string, update: SessionUpdateOf<'subagent_update'>): void {
    const target: WorkTarget = { type: 'subagent', sessionId: update.sessionId };
    this.patch(target, parent, { cancel: cancelOf(update.capabilities), taskId: markedTask(update._meta) });
    if (update.state != null) this.childState(update.sessionId, update.state);
  }

  /** The same state reaches the child and its parent's mirror; either settles a stop once. */
  private childState(session: string, state: SessionState): void {
    const key = workTargetKey({ type: 'subagent', sessionId: session });
    const child = this.items.get(key);
    if (!child) return;
    const idle = state.state === 'idle';
    if (child.idle !== idle) {
      child.idle = idle;
      this.changed();
    }
    if (idle) this.settle(key, state.stopReason === 'cancelled' ? 'stopped' : 'ended');
    else if (state.state === 'unknown') this.settle(key, 'unconfirmed');
  }

  /** `cancel` and `taskId` patch: undefined leaves, `null` clears. Nothing is kept for an item never offered. */
  private patch(target: WorkTarget, session: string, change: { cancel?: boolean; taskId?: string | null }): void {
    const key = workTargetKey(target);
    const known = this.items.get(key);
    if (!known && !change.cancel && !change.taskId) return;
    const item = known ?? { root: this.rootOf(session), target, cancel: false };
    const taskId = change.taskId === undefined ? item.taskId : (change.taskId ?? undefined);
    const cancel = change.cancel ?? item.cancel;
    if (known && known.cancel === cancel && known.taskId === taskId) return;
    this.items.set(key, { ...item, cancel, taskId });
    this.changed();
  }

  private end(target: WorkTarget, end: WorkEnd): void {
    const key = workTargetKey(target);
    if (this.items.delete(key)) this.changed();
    this.settle(key, end);
  }

  private settle(key: string, end: WorkEnd): void {
    const set = this.waiters.get(key);
    if (!set) return;
    this.waiters.delete(key);
    for (const listener of set) listener(end);
  }

  private changed(): void {
    this.revision += 1;
    for (const listener of this.listeners) listener();
  }
}
