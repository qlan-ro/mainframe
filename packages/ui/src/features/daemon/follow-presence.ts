import type { DaemonTarget } from '@qlan-ro/mainframe-types';
import { getActiveDaemon, subscribeActiveDaemon } from '@/lib/daemon/active-daemon';
import { isWorkspace } from '@/lib/daemon/workspace';
import { getHost } from '@/lib/host';

function follow({ id, kind, baseUrl, token }: DaemonTarget): void {
  // A project worker is shared: one person at a desk must not silence everyone's phone.
  const paired = kind === 'remote' && !isWorkspace(id);
  getHost()
    .presence.follow(paired ? { baseUrl, token } : null)
    .catch((err: unknown) => console.warn('[follow-presence] the shell did not take the worker', err));
}

/** Keeps the shell told which paired computer the window works with, so that one hears when someone is at this one. */
export function installPresenceFollower(): () => void {
  follow(getActiveDaemon());
  return subscribeActiveDaemon(follow);
}
