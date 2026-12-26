import type { AppendMessage } from '@assistant-ui/react';
import type { PromptRemedy, PromptSendMeta } from '@qlan-ro/mainframe-types';
import type { PromptExtensions } from '@qlan-ro/mainframe-client-core';
import type { PromptSubmission } from '@qlan-ro/mainframe-client-core/controller/acp-prompt-submissions';
import { unarchiveNativeSession } from '../../../lib/api/chats';
import { uploadAttachments, type UploadAttachmentItem } from '../../../lib/api/attachments';
import {
  acceptWorktreeOffer as postAcceptWorktreeOffer,
  dismissWorktreeOffer as postDismissWorktreeOffer,
} from '../../../lib/api/git';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { mfToast } from '@/lib/toast';
import { matchCommandInvocation } from '../commands/command-registry';
import { parseSendInput, type SendInput } from './parse-send-input';
import { buildPendingMessage } from '@qlan-ro/mainframe-client-core/controller/chat-reconcile';
import { sendErrorMessage, sendRefusal } from './describe-send-error';
import { keyedMessageId } from './keyed-message-id';
import { sendIdentity, sendMetaOf } from './steer';
import { restoreSentCapture } from '../composer/draft-content/draft-content-store';
import { toUploadItems } from '../composer/attachment-adapter';
import { failUnsent, getUnsent, markPrompted, markRetrying, unsentIdOf } from '../composer/unsent/unsent-store';
import { reportUnsent } from '../composer/unsent/report-unsent';
import { useHeldQueue } from '../composer/queue/held-queue-store';
import { inTranscript, type ShownHeld } from '../composer/queue/held-batch';
import {
  followHeld,
  recoverStopped,
  submitSend,
  withAttachments,
  type KeyedPending,
  type SentMessage,
} from './send-outcome';
import { assertLive, StoppedBeforeWrite, type SendAttempt } from './send-attempt';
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

/** A new send's optimistic message, under the key every attempt of it carries. A command mid-turn is held like any other send. */
function newPending(host: ChatActionHost, message: AppendMessage, { text, uploadItems }: SendInput): KeyedPending {
  const running = host.getState().runState.type === 'running';
  const sendMeta = sendMetaOf(message, running && !matchCommandInvocation(text));
  const steer = sendMeta.delivery === 'steer';
  const unsentId = unsentIdOf(message);
  return {
    ...buildPendingMessage(host.getDaemonId(), text, sendMeta, uploadItems),
    ...sendIdentity(message),
    ...(running && !steer && host.showsQueue() ? { queueing: true } : {}),
    ...(unsentId ? { unsentId } : {}),
  };
}

/** A steer's queue row can list it before its prompt is answered: the bubble learns the row's id from its key. */
function keyPending(host: ChatActionHost, { clientId, idempotencyKey, sendMeta }: KeyedPending): void {
  if (sendMeta?.delivery !== 'steer') return;
  void keyedMessageId(host.getDaemonId(), idempotencyKey).then((messageId) =>
    host.dispatch({ type: 'local.message.keyed', clientId, messageId }),
  );
}

export async function sendChatMessage(
  host: ChatActionHost,
  message: AppendMessage,
  retainAttachmentsForRetry = false,
): Promise<void> {
  const unsentId = unsentIdOf(message);
  if (refuseIfDirectoryMissing(host)) {
    failUnsent(unsentId, new Error('The working directory is missing.'));
    return;
  }

  const input = parseSendInput(message);
  if (!input) {
    failUnsent(unsentId, new Error('There is nothing in it to send.'));
    return;
  }
  const { uploadItems } = input;
  const sentIds = (message.attachments ?? []).map((attachment) => attachment.id);
  const pending: KeyedPending = {
    ...newPending(host, message, input),
    ...(retainAttachmentsForRetry && { retainAttachmentsForRetry: true as const }),
  };
  host.dispatch({ type: 'local.message.queued', pending });
  keyPending(host, pending);
  host.dispatch({ type: 'run.started', optimistic: true });
  const sent: SentMessage = { pending, uploadItems, sentIds, attempt: host.beginSend() };
  host.announceUserSend();
  await deliver(host, sent, unsentId);
}

/** Uploads and writes a new send. A Stop before the write gives it back; any other failure fails it. */
async function deliver(host: ChatActionHost, sent: SentMessage, unsentId: string | undefined): Promise<void> {
  const { pending, uploadItems, sentIds, attempt } = sent;
  let attachmentIds: readonly string[] | undefined;
  try {
    // The prompt needs the facade client, which needs the config seed —
    // load() is deduped, so repeat sends resolve instantly.
    await host.load();
    assertLive(attempt?.live);
    attachmentIds = await uploadOnce(host, pending.clientId, uploadItems);
    assertLive(attempt?.live);
    markPrompted(unsentId);
    await submitSend(host, withUploads(sent, attachmentIds));
  } catch (error) {
    if (error instanceof StoppedBeforeWrite) return recoverStopped(host, withUploads(sent, attachmentIds), error);
    const stage = uploadItems.length > 0 && attachmentIds === undefined ? 'upload' : 'send';
    host.dispatch({ type: 'local.message.failed', clientId: pending.clientId, error, stage, pending });
    // Preview captures go back to the draft with their notes; with nothing else attached that is all of it.
    const restored = sentIds.filter(restoreSentCapture);
    if (restored.length > 0 && restored.length === sentIds.length) {
      host.dispatch({ type: 'local.message.attachments_restored', clientId: pending.clientId });
    }
    failUnsent(unsentId, error);
    reportUnsent(unsentId);
    throw error;
  }
}

function withUploads(sent: SentMessage, attachmentIds: readonly string[] | undefined): SentMessage {
  return attachmentIds?.length ? { ...sent, pending: { ...sent.pending, attachmentIds } } : sent;
}

export async function retryChatMessage(host: ChatActionHost, clientId: string, remedy?: PromptRemedy): Promise<void> {
  const pending = host.getState().pendingUserMessages[clientId];
  if (pending?.status !== 'failed') return;
  if (refuseIfDirectoryMissing(host)) return;

  const { unsentId } = pending;
  const entry = getUnsent(unsentId);
  if (entry && !entry.failure) return;
  const uploadItems = entry ? toUploadItems(entry.sent) : (pending.attachments ?? []);
  markRetrying(unsentId);
  host.dispatch({ type: 'local.message.retrying', clientId });
  // The reducer took its failure off.
  const retried = host.getState().pendingUserMessages[clientId] ?? pending;
  host.dispatch({ type: 'run.started', optimistic: true });
  const attempt = host.beginSend();
  host.announceUserSend();

  try {
    if (remedy === 'unarchive_native_session') await unarchiveNativeSession(host.getPort(), host.getDaemonId());
    await host.load();
    assertLive(attempt.live);
    // The same key and prompt, uploads included: a daemon that has the key answers with its message.
    const attachmentIds = retried.attachmentIds ?? (await uploadOnce(host, clientId, uploadItems));
    assertLive(attempt.live);
    markPrompted(unsentId);
    const idempotencyKey = pending.idempotencyKey ?? crypto.randomUUID();
    await submitSend(host, {
      pending: { ...retried, status: 'pending', idempotencyKey, ...(attachmentIds?.length && { attachmentIds }) },
      uploadItems,
      sentIds: [],
      attempt,
    });
  } catch (error) {
    // The failed message and its Retry come back as they were, files not uploaded yet included.
    host.dispatch({ type: 'local.message.failed', clientId, error, stage: 'send', pending, retainAttachments: true });
    failUnsent(unsentId, error);
    if (!(error instanceof StoppedBeforeWrite)) throw error;
  }
}

/** Uploads a send's files once: every later attempt of it carries the ids recorded here. */
async function uploadOnce(
  host: ChatActionHost,
  clientId: string,
  uploadItems: readonly UploadAttachmentItem[],
): Promise<readonly string[] | undefined> {
  if (uploadItems.length === 0) return undefined;
  const attachmentIds = await uploadAttachments(host.getPort(), host.getDaemonId(), [...uploadItems]);
  if (attachmentIds.length) host.dispatch({ type: 'local.message.uploaded', clientId, attachmentIds });
  return attachmentIds;
}

/** The user restored or discarded a draft's first message: its failed bubble, and the Retry on it, go too. */
export function dropFailedMessage(host: ChatActionHost, unsentId: string): void {
  for (const { clientId, status, unsentId: id } of Object.values(host.getState().pendingUserMessages)) {
    if (id === unsentId && status === 'failed') host.dispatch({ type: 'local.message.reconciled', clientId });
  }
}

/**
 * Send a held row, then line the rows behind it up again in their order: prompts
 * are admitted in the order they are written. They are claimed first, so a second
 * press (or another window) finds nothing to send, and each leaves the store once
 * its prompt is written: the daemon keeps it from then on, across a quit. What
 * does not go in comes back where it stood (`followHeld`). A Stop meanwhile takes
 * back the rows that have not gone out. Given the rows the user saw, it sends those or, if they changed, none.
 */
export async function sendHeldMessages(
  host: ChatActionHost,
  firstId: string,
  shown?: readonly ShownHeld[],
): Promise<'changed' | void> {
  const chatId = host.getDaemonId();
  const held = useHeldQueue.getState();
  const daemonId = getActiveDaemon().id;
  const press = crypto.randomUUID();
  const rows = shown
    ? held.claimShown(chatId, shown, press, inTranscript(host.getState()))
    : held.claimFrom(chatId, firstId, press);
  if (rows === null) return 'changed';
  // Another press holds the claims, and gives them back itself.
  if (rows.length === 0) return;
  const attempt = host.beginSend();
  let announced = false;
  try {
    // The prompt needs the facade client; failing here, nothing has gone out.
    await host.load();
    for (const row of rows) {
      if (getActiveDaemon().id !== daemonId) break;
      const { messageId, content, attachmentIds } = row;
      const key = row.idempotencyKey ?? crypto.randomUUID();
      // Removed meanwhile, with its chat say, stopped, or no longer this press's: not sent.
      if (!held.startSending(chatId, messageId, press, key)) continue;
      // Once, as the first row starts going out and before the prompt resolves, like `sendChatMessage`:
      // a CLI cold start must not land the jump on a reader who has since scrolled on.
      if (!announced) host.announceUserSend();
      announced = true;
      let submission: PromptSubmission;
      try {
        submission = await host.sendPrompt(content, withAttachments({}, attachmentIds), key, attempt.live);
      } catch (error) {
        if (error instanceof StoppedBeforeWrite) return held.unstart(chatId, row, press);
        const reason = sendRefusal(error);
        if (reason !== undefined) {
          console.warn('[chat] held message refused', { chatId, messageId, raw: sendErrorMessage(error) });
          held.refuse(chatId, messageId, press, reason);
        }
        throw error;
      }
      held.remove(chatId, messageId);
      followHeld(chatId, row, submission);
    }
  } finally {
    held.releasePress(chatId, press);
  }
}

export function markAttachmentsRestoredForFailure(host: ChatActionHost, error: unknown): void {
  const failed = Object.values(host.getState().pendingUserMessages)
    .filter((pending) => pending.status === 'failed' && pending.error === error)
    .sort((a, b) => b.createdAt - a.createdAt)[0];
  if (failed) host.dispatch({ type: 'local.message.attachments_restored', clientId: failed.clientId });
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
