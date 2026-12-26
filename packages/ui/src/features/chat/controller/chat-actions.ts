import type { AppendMessage } from '@assistant-ui/react';
import type { PromptSendMeta } from '@qlan-ro/mainframe-types';
import type { PromptExtensions } from '@qlan-ro/mainframe-client-core';
import type { PromptSubmission } from '@qlan-ro/mainframe-client-core/controller/acp-prompt-submissions';
import {
  acceptWorktreeOffer as postAcceptWorktreeOffer,
  dismissWorktreeOffer as postDismissWorktreeOffer,
} from '../../../lib/api/git';
import { mfToast } from '@/lib/toast';
import { matchCommandInvocation } from '../commands/command-registry';
import { parseSendInput, type SendInput } from './parse-send-input';
import { add, change, scope, reserve, getRecord, isHere, outboxIdOf, recordsOf } from '../outbox/outbox';
import { heldRecords, sameBatch, shownHeld, type ShownHeld } from '../outbox/held-rows';
import { deliver, type Delivery } from './deliver';
import type { SendAttempt } from './send-attempt';
import { sendKeyOf, sendMetaOf } from './steer';
import type { ChatStateEvent, ChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';

export interface ChatActionHost {
  getPort(): number;
  /** The daemon chat id at call time (it flips on `setRemoteId`). */
  getDaemonId(): string;
  getState(): ChatThreadState;
  dispatch(event: ChatStateEvent): void;
  /** The controller's deduped load — resolves instantly once seeded. */
  load(): Promise<void>;
  /** Writes one logical send under `key` once the session is active; rejects when it cannot be written, or `live` says a Stop came first. */
  sendPrompt(text: string, meta: PromptSendMeta, key: string, live?: () => boolean): Promise<PromptSubmission>;
  /** Call once a send has started its run: what a Stop since then makes of it. */
  beginSend(): SendAttempt;
  /** The daemon answered `attempt`, in or not: its run settles against the daemon's own state. */
  settleAnswered(attempt: SendAttempt, uncertain?: boolean): void;
  promptExtensions(): PromptExtensions;
  /** Whether a send held behind a running turn shows as a queue row. */
  showsQueue(): boolean;
  /** The send `clientId` was inserted as `messageId`. */
  sendInserted(messageId: string, clientId: string, steered: boolean): void;
  /** Tells the chat's transcript the user sent something (`user-sent.ts`). Call only once a send is really under way. */
  announceUserSend(): void;
}

export function refuseIfDirectoryMissing(host: ChatActionHost): boolean {
  const chat = host.getState().chatConfig;
  if (chat?.directoryMissing !== true) return false;
  mfToast.error('Can’t send — the working directory is missing', {
    description: chat.missingDirectoryPath ?? 'The directory this session runs in no longer exists.',
  });
  return true;
}

/** From here on the outbox owns the message. `inTranscript`: this page has no message box to show a failed one. */
export async function sendChatMessage(
  host: ChatActionHost,
  message: AppendMessage,
  { inTranscript = false }: { inTranscript?: boolean } = {},
): Promise<void> {
  const input = parseSendInput(message);
  const known = outboxIdOf(message);
  if (!input) {
    if (known) change(known, ['sending'], () => ({ state: 'failed', reason: 'There is nothing in it to send.' }));
    return;
  }
  const missing = refuseIfDirectoryMissing(host);
  if (missing && inTranscript) return;
  const { record, queueing } = outgoing(host, message, input, inTranscript);
  // Its chat went, and it with it.
  if (!record) return;
  if (missing) {
    change(record.id, ['sending'], () => ({ state: 'failed', reason: 'The working directory is missing.' }));
    return;
  }
  await deliver(host, record, { queueing });
}

/** A new send's record. A command mid-turn is held like any other send. */
function outgoing(host: ChatActionHost, message: AppendMessage, { text, uploadItems }: SendInput, bubble: boolean) {
  const running = host.getState().runState.type === 'running';
  const sendMeta = sendMetaOf(message, running && !matchCommandInvocation(text));
  const chat = host.getState().chatConfig;
  const place = scope(host.getDaemonId(), host.getPort());
  const taskKey = chat?.taskKey;
  const linked =
    chat && !chat.taskStartedAt && !host.getState().messages.length && taskKey?.startsWith('issue:')
      ? { setup: { taskKey, adapterId: chat.adapterId, projectId: chat.projectId ?? undefined }, cloud: place.cloud }
      : {};
  const fields = {
    chat: host.getDaemonId(),
    message: { text, ...(uploadItems.length > 0 && { attachments: uploadItems }), sendMeta },
    ...(chat && { temporary: chat.temporary === true, projectId: chat.projectId ?? undefined }),
    ...(bubble && { bubble: true as const }),
  };
  const known = outboxIdOf(message);
  const own = sendKeyOf(message);
  const record =
    known === undefined
      ? getRecord(add(place, { ...linked, ...fields, ...(own && { id: own, key: own }) }))
      : change(known, ['sending'], (r) => ({ ...(!r.setup?.taskKey && linked), ...fields }));
  return { record, queueing: running && sendMeta.delivery !== 'steer' && host.showsQueue() };
}

const RESENDABLE = ['failed', 'uncertain', 'returned'] as const;

/**
 * Sends a record again as it is: the same key and files, so a daemon that has it answers with its message. Resolves
 * whether it was there to send.
 */
export async function retryChatMessage(
  host: ChatActionHost,
  id: string,
  how: Pick<Delivery, 'remedy' | 'attempt' | 'quiet'> = {},
): Promise<boolean> {
  const found = getRecord(id);
  if (!found || !isHere(found, host.getDaemonId()) || !found.message || found.lost?.length) return false;
  if (refuseIfDirectoryMissing(host)) return false;
  const act = reserve(id, RESENDABLE, () => ({
    state: 'sending',
    reason: undefined,
    remedy: undefined,
    stopped: undefined,
  }));
  if (!act) return false;
  await deliver(host, act.held, { ...how, before: found });
  return true;
}

/**
 * Sends a queue row the daemon gave back or, given the rows the person saw, exactly those in their order: if they
 * changed, none. A Stop meanwhile keeps the ones that have not gone out.
 */
export async function sendHeldMessages(
  host: ChatActionHost,
  id: string,
  seen?: readonly ShownHeld[],
): Promise<'changed' | void> {
  if (recordsOf(host.getDaemonId()).some((r) => r.queued && r.lost?.length && (!seen ? r.id === id : true)))
    return 'changed';
  // Another press is on its way, and what goes out keeps its order.
  if (recordsOf(host.getDaemonId()).some(({ queued, state, written }) => queued && state === 'sending' && !written))
    return;
  const rows = heldRecords(host.getState());
  if (seen && !sameBatch(rows.map(shownHeld), seen)) return 'changed';
  const attempt = host.beginSend();
  let quiet = false;
  for (const row of seen ? rows : rows.filter((record) => record.id === id)) {
    if (!attempt.live()) return;
    const went = await retryChatMessage(host, row.id, { attempt, quiet });
    if (!went && getRecord(row.id)) return;
    quiet = went || quiet;
  }
}

/**
 * Accept a worktree-switch offer. The offer is left pending: only the daemon's
 * `worktree.offer.resolved` removes it, so a rebind that fails server-side
 * still leaves the user something to retry.
 */
export async function acceptWorktreeOffer(host: ChatActionHost, worktreePath: string): Promise<void> {
  host.dispatch({ type: 'worktree.switch.started', worktreePath });
  try {
    await postAcceptWorktreeOffer(host.getPort(), host.getDaemonId(), worktreePath);
  } catch (error) {
    host.dispatch({ type: 'worktree.switch.failed' });
    mfToast.error('Could not switch worktree', {
      description: error instanceof Error ? error.message : String(error),
    });
    throw error;
  }
}

export async function dismissWorktreeOffer(host: ChatActionHost, worktreePath: string): Promise<void> {
  try {
    await postDismissWorktreeOffer(host.getPort(), host.getDaemonId(), worktreePath);
  } catch (error) {
    mfToast.error('Could not dismiss worktree offer', {
      description: error instanceof Error ? error.message : String(error),
    });
    throw error;
  }
}
