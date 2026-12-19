/**
 * Opens the destination chat of a committed move. Activation is repeatable and
 * returns the same chat, so this is also how an interrupted move is finished.
 */
import type { Chat, DaemonTarget } from '@qlan-ro/mainframe-types';
import type { MoveLink } from '@qlan-ro/mainframe-client-core/api/session-moves';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { openSessionOn } from '@/lib/session-nav';
import { connectWorkspace } from '../project-workers/workspace-access';
import { connectDestination, linkDestination, type MoveDestination } from './destinations';
import { workerLabel } from '../projects/placement/worker-client';
import { activate } from './move-flow';

type Switch = (target: DaemonTarget) => Promise<void>;

async function activateOn(dest: MoveDestination, link: MoveLink): Promise<{ chat: Chat; target: DaemonTarget }> {
  const client = await connectDestination(dest);
  try {
    const outcome = await activate(client.moves, link);
    if (outcome.kind !== 'moved') throw new Error(`${dest.label} didn’t open the continuation. Try again.`);
    return { chat: outcome.chat, target: client.target };
  } finally {
    client.close();
  }
}

async function switchTo(dest: MoveDestination, target: DaemonTarget, change: Switch) {
  if (getActiveDaemon().id === dest.id) return;
  if (dest.grant) await connectWorkspace(dest.grant.worker, dest.grant.account, change);
  else await change(target);
  if (getActiveDaemon().id !== dest.id) throw new Error(`Couldn’t switch to ${dest.label}.`);
}

/** The original stays read-only whatever happens here. */
export async function openContinuation(link: MoveLink, localId: string, change: Switch) {
  const dest = await linkDestination(link.workerId, localId, workerLabel(link.workerId));
  const { chat, target } = await activateOn(dest, link);
  await switchTo(dest, target, change);
  openSessionOn(dest.id, chat.id);
}
