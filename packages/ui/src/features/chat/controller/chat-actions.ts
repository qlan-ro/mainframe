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
  const own = sendKeyOf(message);
  const existing = own && recordsOf(host.getDaemonId()).find((r) => r.key === own);
  if (existing) {
    const { message } = existing;
    if (message?.text !== input.text) throw new Error('Couldn’t send this message.');
    if (existing.lost?.length) {
      const names = new Set(input.uploadItems.map((file) => file.name));
      if (existing.lost.some((name) => !names.has(name))) throw new Error('Couldn’t send this message.');
      change(existing.id, RESENDABLE, () => ({
        message: { ...message, attachments: input.uploadItems, attachmentIds: undefined },
        lost: undefined,
      }));
    }
    await retryChatMessage(host, existing.id);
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
      ? getRecord(add(place, { cloud: place.cloud, ...fields, ...(own && { id: own, key: own }) }))
      : change(known, ['sending'], (r) => ({ ...(!r.setup?.taskKey && { cloud: place.cloud }), ...fields }));
  return { record, queueing: running && sendMeta.delivery !== 'steer' && host.showsQueue() };
}

const RESENDABLE = ['failed', 'uncertain', 'returned'] as const;
const beginRetry = () => ({ state: 'sending' as const, reason: undefined, remedy: undefined, stopped: undefined });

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
  const act = reserve(id, RESENDABLE, beginRetry);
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
  // Another press is on its way, and what goes out keeps its order.
  if (recordsOf(host.getDaemonId()).some(({ queued, state, written }) => queued && state === 'sending' && !written))
    return;
  const rows = heldRecords(host.getState());
  if (rows.some((r) => r.lost?.length && (seen || r.id === id))) return 'changed';
  if (seen && !sameBatch(rows.map(shownHeld), seen)) return 'changed';
  if (refuseIfDirectoryMissing(host)) return;
  const batch = seen ? rows : rows.filter((r) => r.id === id);
  const claims = batch.map((r) => reserve(r.id, RESENDABLE));
  try {
    if (claims.some((claim) => !claim)) return 'changed';
    const attempt = host.beginSend();
    let quiet = false;
    for (const claim of claims) {
      if (!claim?.current() || !attempt.live() || !isHere(claim.before, host.getDaemonId())) return;
      const before = claim.before;
      const next = change(before.id, RESENDABLE, beginRetry, claim.token, false, true);
      if (!next) return;
      await deliver(host, next, { before, attempt, quiet });
      quiet = true;
    }
  } finally {
    for (const claim of claims) claim?.release();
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
    mfToast.error('Couldn’t switch the worktree', {
      description: error instanceof Error ? error.message : String(error),
    });
    throw error;
  }
}

export async function dismissWorktreeOffer(host: ChatActionHost, worktreePath: string): Promise<void> {
  try {
    await postDismissWorktreeOffer(host.getPort(), host.getDaemonId(), worktreePath);
  } catch (error) {
    mfToast.error('Couldn’t dismiss the worktree offer', {
      description: error instanceof Error ? error.message : String(error),
    });
    throw error;
  }
}
