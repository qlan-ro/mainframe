import type { DaemonEvent } from '@qlan-ro/mainframe-types';

export interface Followed<T> {
  readonly value?: T;
  /** Set only while there is no value to show. */
  readonly error?: unknown;
}

export interface ComputerFollower<T> {
  subscribe: (listener: () => void) => () => void;
  get: () => Followed<T>;
  refresh: () => Promise<void>;
}

const NOTHING = {};

/**
 * What the daemon says of Computer Use, read again whenever it says that changed: of one chat,
 * or without a `chatId` of the worker. The last answer stays while a later read fails.
 */
export function followComputer<T>(
  read: () => Promise<T>,
  onEvent: (listener: (event: DaemonEvent) => void) => () => void,
  chatId?: string,
): ComputerFollower<T> {
  const listeners = new Set<() => void>();
  let held: Followed<T> = NOTHING;
  let revision = 0;
  let stop: (() => void) | undefined;

  function set(next: Followed<T>) {
    held = next;
    listeners.forEach((listener) => listener());
  }

  async function refresh() {
    const mine = ++revision;
    try {
      const value = await read();
      if (mine === revision) set({ value });
    } catch (error) {
      if (mine === revision && held.value === undefined) set({ error });
    }
  }

  function heard(event: DaemonEvent) {
    const concerns = event.type === 'computer.updated' && (event.chatId === undefined || event.chatId === chatId);
    if (concerns || event.type === 'connection.ready') void refresh();
  }

  return {
    get: () => held,
    refresh,
    subscribe(listener) {
      listeners.add(listener);
      if (listeners.size === 1) {
        stop = onEvent(heard);
        void refresh();
      }
      return () => {
        listeners.delete(listener);
        if (listeners.size > 0) return;
        stop?.();
        revision++;
      };
    },
  };
}
