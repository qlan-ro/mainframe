/**
 * Opens the destination chat of a committed move. Activation is repeatable and
 * returns the same chat, so this is also how an interrupted move is finished.
 */
import { workerInSentence } from '@/lib/daemon/local-target';
import type { DaemonTarget } from '@qlan-ro/mainframe-types';
import type { ActivatedChat, MoveLink, CheckoutReview } from '@qlan-ro/mainframe-client-core/api/session-moves';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { openSessionOn } from '@/lib/session-nav';
import type { ParkedAt } from '../chat/runtime/draft-stash';
import type { DaemonSwitch } from '../daemon/switch-options';
import { useCloudAccount } from '../cloud/account';
import { connectWorkspace, isWorkspace } from '../project-workers/workspace-access';
import { mfToast } from '@/lib/toast';
import { reloadProjects } from '@/store/projects';
import {
  connectDestination,
  linkDestination,
  projectWorker,
  type DestinationClient,
  type MoveDestination,
} from './destinations';
import { dropHeld, type HeldHandoff } from './held-handoffs';
import { moveUnsent } from './move-unsent';
import { clearMove } from './moves';
import { senderOf } from './offers';
import { moveRecords } from './recovery';
import { sourceMoves } from './status';
import { ApiRequestError } from '@qlan-ro/mainframe-client-core/api/http';

export class ChangedCheckout extends Error {
  constructor(
    readonly review: CheckoutReview,
    readonly label: string,
    readonly changedAgain: boolean,
  ) {
    super('The files changed after the move. Choose Open session on the original to review them.');
  }
}

type Switch = (target: DaemonTarget) => Promise<void>;

type Receipt = Pick<MoveLink, 'projectId' | 'moveId' | 'fingerprint'>;

/**
 * `reviewed` is the checkout the person looked at last. Files changed since then have to be reviewed again.
 * `person` handed the chat over, when it came from someone else.
 */
export async function activateReviewed(
  { moves, label }: Pick<DestinationClient, 'moves' | 'label'>,
  { projectId, moveId, fingerprint }: Receipt,
  { reviewed, person }: { reviewed?: string; person?: string } = {},
): Promise<ActivatedChat> {
  const receipt = { moveId, fingerprint };
  try {
    return await moves.activate(projectId, { ...receipt, reviewedFingerprint: reviewed, person });
  } catch (error) {
    if (!(error instanceof ApiRequestError) || error.status !== 409) throw error;
    const snapshot = await moves.reviewCheckout(projectId, receipt);
    if (snapshot.git.manifest.fingerprint === (reviewed ?? fingerprint)) throw error;
    throw new ChangedCheckout(snapshot, label, !!reviewed);
  }
}

async function activateOn(dest: MoveDestination, link: MoveLink, reviewed?: string) {
  const client = await connectDestination(dest);
  try {
    if (client.linkId !== link.workerId) throw new Error('The destination worker changed. Check its pairing.');
    return { chat: await activateReviewed(client, link, { reviewed }), target: client.target };
  } finally {
    client.close();
  }
}

/** Shows the chat on its worker, switching to that worker first when it isn't the one in use. */
export async function showOn(dest: MoveDestination, target: DaemonTarget, chatId: string, change: Switch) {
  await switchTo(dest, target, change);
  // A clone may have just added the project, or given it its folder.
  await reloadProjects(0);
  void openSessionOn(dest.id, chatId);
}

async function switchTo(dest: MoveDestination, target: DaemonTarget, change: Switch) {
  if (getActiveDaemon().id === dest.id) return;
  if (dest.grant) await connectWorkspace(dest.grant.worker, dest.grant.account, change);
  else await change(target);
  if (getActiveDaemon().id !== dest.id) throw new Error(`Couldn’t switch to ${workerInSentence(dest.label)}.`);
}

interface TakenOver {
  chatId: string;
  offerId: string;
  title: string;
}

/** Opens a chat another member handed over, once it is this person's own. */
export async function showTakenOver(
  dest: MoveDestination,
  target: DaemonTarget,
  { chatId, offerId, title }: TakenOver,
  change: Switch,
) {
  dropHeld(offerId, dest.id);
  await showOn(dest, target, chatId, change);
  mfToast.success(`“${title}” is yours now`, { description: 'Your agent starts when you send a message.' });
}

async function heldOn({ worker, projectId }: HeldHandoff): Promise<MoveDestination> {
  if (!isWorkspace(worker.id) || getActiveDaemon().id === worker.id) return worker;
  const { account } = useCloudAccount.getState();
  if (!account) throw new Error('Sign in to Mainframe Cloud to open this session.');
  return projectWorker(worker.id, account, projectId);
}

/** Finishes a take-over that was completed but never opened. */
export async function openHeld(held: HeldHandoff, change: Switch, reviewed?: string) {
  const { localProjectId: projectId, moveId, fingerprint, offerId, title } = held;
  const dest = await heldOn(held);
  const client = await connectDestination(dest);
  try {
    const chat = await activateReviewed(
      client,
      { projectId, moveId, fingerprint },
      { reviewed, person: senderOf(offerId) },
    );
    await showTakenOver(dest, client.target, { chatId: chat.id, offerId, title }, change);
  } finally {
    client.close();
  }
}

/** Tells the original's worker, still the one in use, which chat to list instead. A lost report leaves both listed. */
async function reportArrival(source: string, original: string, { moveId, fingerprint }: MoveLink, chatId: string) {
  if (getActiveDaemon().id !== source) return;
  await sourceMoves()
    .arrived(original, { moveId, fingerprint, chatId })
    .catch((error: unknown) => console.warn('[session-moves] the original stays listed', error));
}

type Original = { id: string; projectId: string };

/** The switch that also takes the original's unsent message to the chat that continues it. */
const switchWithDraft =
  (change: DaemonSwitch, from: ParkedAt, to: ParkedAt): Switch =>
  (target) =>
    change(target, { onLeave: () => void moveUnsent(from, to) });

/** The original stays read-only whatever happens here. */
export async function openContinuation(link: MoveLink, original: Original, change: DaemonSwitch, reviewed?: string) {
  const source = getActiveDaemon().id;
  const dest = await linkDestination(link.workerId, original.projectId);
  const { chat, target } = await activateOn(dest, link, reviewed);
  await reportArrival(source, original.id, link, chat.id);
  moveRecords.drop(link.moveId);
  clearMove(link.moveId);
  const from = { workerId: source, chatId: original.id };
  const carrying = switchWithDraft(change, from, { workerId: dest.id, chatId: chat.id });
  await showOn(dest, target, chat.id, carrying);
  if (chat.nextStep?.status === 'failed')
    mfToast.error('The agent didn’t get its next step. Send it yourself.', { description: chat.nextStep.error });
}
