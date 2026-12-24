/**
 * session-nav — a module-level seam for switching the active session by chat id.
 *
 * Callers outside the React tree (the global `mfToast`, WS event routers) can
 * request opening a session without reaching through to the assistant-ui
 * runtime. A root component inside the AssistantRuntimeProvider registers the
 * real navigator (`aui.threads.switchToThread`, which resolves a remoteId
 * via the thread-id map); everything else calls `openSessionById`.
 */

import { getActiveDaemon } from './daemon/active-daemon';

type SessionNavigator = (chatId: string) => void;

let navigator: SessionNavigator | null = null;
let navigatorDaemon: string | null = null;
let waiting: { daemonId: string; chatId: string } | null = null;

/** Register (or clear, with `null`) the active session navigator, bound to the daemon it was mounted for. */
export function setSessionNavigator(fn: SessionNavigator | null): void {
  navigator = fn;
  navigatorDaemon = fn ? getActiveDaemon().id : null;
  if (fn && waiting?.daemonId === navigatorDaemon) {
    const { chatId } = waiting;
    waiting = null;
    fn(chatId);
  }
}

/**
 * Open `chatId` once the shell of `daemonId` is mounted. After a switch the
 * previous daemon's navigator can still be registered; it must not receive it.
 */
export function openSessionOn(daemonId: string, chatId: string): void {
  if (navigator && navigatorDaemon === daemonId && getActiveDaemon().id === daemonId) {
    waiting = null;
    navigator(chatId);
    return;
  }
  waiting = { daemonId, chatId };
}

/**
 * Switch the active session to `chatId`. Returns `false` (and warns) when no
 * navigator is registered yet — e.g. a toast fired before the shell mounted.
 */
export function openSessionById(chatId: string): boolean {
  if (!navigator) {
    console.warn(`[session-nav] no navigator registered; cannot open ${chatId}`);
    return false;
  }
  navigator(chatId);
  return true;
}
