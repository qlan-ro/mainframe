/**
 * Opens the destination chat of a committed move. Activation is repeatable and
 * returns the same chat, so this is also how an interrupted move is finished.
 */
import type { Chat, DaemonTarget } from '@qlan-ro/mainframe-types';
import type { MoveLink, CheckoutReview } from '@qlan-ro/mainframe-client-core/api/session-moves';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { openSessionOn } from '@/lib/session-nav';
import { connectWorkspace } from '../project-workers/workspace-access';
import { connectDestination, linkDestination, type MoveDestination } from './destinations';
import { ApiRequestError } from '@qlan-ro/mainframe-client-core/api/http';

export class ChangedCheckout extends Error {
  constructor(
    readonly review: CheckoutReview,
    readonly label: string,
    readonly changedAgain: boolean,
  ) {
    super('The files changed after the move. Choose Open chat on the original to review them.');
  }
}

type Switch = (target: DaemonTarget) => Promise<void>;

async function activateOn(
  dest: MoveDestination,
  link: MoveLink,
  reviewed?: string,
): Promise<{ chat: Chat; target: DaemonTarget }> {
  const client = await connectDestination(dest);
  try {
    if (client.linkId !== link.workerId) throw new Error('The destination worker changed. Check its pairing.');
    const { moveId, fingerprint } = link;
    const receipt = { moveId, fingerprint };
    try {
      const chat = await client.moves.activate(link.projectId, { ...receipt, reviewedFingerprint: reviewed });
      return { chat, target: client.target };
    } catch (error) {
      if (!(error instanceof ApiRequestError) || error.status !== 409) throw error;
      const snapshot = await client.moves.reviewCheckout(link.projectId, receipt);
      if (snapshot.git.manifest.fingerprint === (reviewed ?? fingerprint)) throw error;
      throw new ChangedCheckout(snapshot, dest.label, !!reviewed);
    }
  } finally {
    client.close();
  }
}

/** Shows the chat on its worker, switching to that worker first when it isn't the one in use. */
export async function showOn(dest: MoveDestination, target: DaemonTarget, chatId: string, change: Switch) {
  await switchTo(dest, target, change);
  openSessionOn(dest.id, chatId);
}

async function switchTo(dest: MoveDestination, target: DaemonTarget, change: Switch) {
  if (getActiveDaemon().id === dest.id) return;
  if (dest.grant) await connectWorkspace(dest.grant.worker, dest.grant.account, change);
  else await change(target);
  if (getActiveDaemon().id !== dest.id) throw new Error(`Couldn’t switch to ${dest.label}.`);
}

/** The original stays read-only whatever happens here. */
export async function openContinuation(link: MoveLink, localId: string, change: Switch, reviewed?: string) {
  const dest = await linkDestination(link.workerId, localId);
  const { chat, target } = await activateOn(dest, link, reviewed);
  await showOn(dest, target, chat.id, change);
}
