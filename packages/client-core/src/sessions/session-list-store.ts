/**
 * The lists each session holds on one facade connection, as ACP sends them: complete in every
 * `session/new` and `session/resume` reply, then replaced in full by each update. A list lives only
 * while its session is active here. It goes when the session leaves the connection, and an update
 * that arrives after that does not bring it back, so a client never shows another session's or an
 * earlier connection's list.
 */
import type { SessionConfigOption, SessionUpdate } from '@qlan-ro/mainframe-types';
import type { SlashCommand } from './session-commands';

export type UpdateSource = (listener: (sessionId: string, update: SessionUpdate) => void) => () => void;

export class SessionListStore<T> {
  private readonly lists = new Map<string, readonly T[]>();
  private readonly listeners = new Set<() => void>();

  constructor(private readonly read: (raw: unknown) => T[]) {}

  /** A setup reply's complete list; omitted means none. An entry this client cannot read is left out. */
  replace(sessionId: string, raw: unknown): void {
    this.lists.set(sessionId, this.read(raw));
    this.notify();
  }

  /** A later complete list, which replaces only a list the session's setup installed on this connection. */
  update(sessionId: string, raw: unknown): void {
    if (this.lists.has(sessionId)) this.replace(sessionId, raw);
  }

  /** Undefined until the session is set up on the current connection, and again once it leaves; `[]` lists none. */
  get(sessionId: string): readonly T[] | undefined {
    return this.lists.get(sessionId);
  }

  forget(sessionId: string): void {
    if (this.lists.delete(sessionId)) this.notify();
  }

  clear(): void {
    if (this.lists.size === 0) return;
    this.lists.clear();
    this.notify();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }
}

/** Where a session's lists go on one connection. */
export interface SessionLists {
  commands?: SessionListStore<SlashCommand>;
  config?: SessionListStore<SessionConfigOption>;
}

/** Runs inside the setup reply's own frame handler, before any update for the session dispatches. */
export function installSessionLists(
  lists: SessionLists | undefined,
  sessionId: string,
  reply: { availableCommands?: unknown; configOptions?: unknown },
): void {
  lists?.commands?.replace(sessionId, reply.availableCommands);
  lists?.config?.replace(sessionId, reply.configOptions);
}

/** The session left this connection; every other session keeps its lists. */
export function forgetSessionLists(lists: SessionLists | undefined, sessionId: string): void {
  lists?.commands?.forget(sessionId);
  lists?.config?.forget(sessionId);
}

/** A new connection starts with no session set up on it. */
export function clearSessionLists(lists: SessionLists): void {
  lists.commands?.clear();
  lists.config?.clear();
}
