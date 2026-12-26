/**
 * What becomes of a send once its prompt is written. Inserted: the bubble goes when the transcript
 * shows the message. Withdrawn by the user (`removed`, `request_cancel`): it goes with nothing kept.
 * Withdrawn otherwise (a Stop, a closed session): it comes back once, as the daemon last queued it
 * when the daemon says, edits from any device included. A draft's first message goes back to the
 * draft unless it was edited meanwhile; any other becomes a held queue row. Refused or uncertain:
 * the bubble fails and offers Retry.
 */
import type { PromptDraft, PromptSendMeta } from '@qlan-ro/mainframe-types';
import { wireDelivery } from '@qlan-ro/mainframe-client-core';
import type { PromptOutcome, PromptSubmission } from '@qlan-ro/mainframe-client-core/controller/acp-prompt-submissions';
import type { PendingUserMessage } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { previewsById, type LocalAttachmentPreview } from '@qlan-ro/mainframe-client-core/controller/local-attachments';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { mfToast } from '@/lib/toast';
import { forgetSentCaptures } from '../composer/draft-content/draft-content-store';
import { useHeldQueue, type HeldMessage } from '../composer/queue/held-queue-store';
import { keepDraft } from '../composer/queue/kept-drafts';
import { reportUnsent } from '../composer/unsent/report-unsent';
import { dropUnsent, failUnsent, getUnsent } from '../composer/unsent/unsent-store';
import type { ChatActionHost } from './chat-actions';
import { StoppedBeforeWrite, type SendAttempt } from './send-attempt';
import { sendErrorMessage, sendRefusal } from './describe-send-error';

/** Withdrawals the user asked for: what they removed stays removed. */
const INTENDED = new Set(['removed', 'request_cancel']);

/** A send with the idempotency key every attempt of it carries. */
export type KeyedPending = PendingUserMessage & { readonly idempotencyKey: string };

export interface SentMessage {
  readonly pending: KeyedPending;
  readonly uploadItems: readonly LocalAttachmentPreview[];
  /** The composer attachments it took, whose preview captures go once it is in. */
  readonly sentIds: readonly string[];
  /** Its run, and whether a Stop came before its prompt was written. */
  readonly attempt?: SendAttempt;
}

export function withUploads(sent: SentMessage, attachmentIds: readonly string[] | undefined): SentMessage {
  return attachmentIds?.length ? { ...sent, pending: { ...sent.pending, attachmentIds } } : sent;
}

export function withAttachments(meta: PromptSendMeta, attachmentIds: readonly string[] | undefined): PromptSendMeta {
  return attachmentIds?.length ? { attachmentIds: [...attachmentIds], ...meta } : meta;
}

/** Writes the send's prompt and follows it to its outcome. Rejects when it cannot be written. */
export async function submitSend(host: ChatActionHost, sent: SentMessage): Promise<void> {
  const { pending, uploadItems } = sent;
  const { attachmentIds } = pending;
  const meta = withAttachments(pending.sendMeta ?? {}, attachmentIds);
  const submission = await host.sendPrompt(pending.text, meta, pending.idempotencyKey, sent.attempt?.live);
  const steerOnly = wireDelivery(meta.delivery, host.promptExtensions().delivery) === 'steer_only';
  // A queue row or a steered turn shows it from here on, with the previews only this window has.
  if (attachmentIds?.length && (pending.queueing || meta.delivery === 'steer')) {
    host.dispatch({ type: 'local.attachments.queued', previews: previewsById(attachmentIds, uploadItems) });
  }
  void submission.outcome.then((outcome) => settle(host, sent, outcome, steerOnly));
}

export function acceptUnsent(host: ChatActionHost, unsentId: string | undefined) {
  const entry = getUnsent(unsentId);
  dropUnsent(unsentId);
  if (entry?.setup?.task && entry.daemonId === getActiveDaemon().id) {
    void entry.setup.task
      .accepted(host.getPort())
      .catch(() => mfToast.error('Message sent. Couldn’t update the task.'));
  }
}

function settle(host: ChatActionHost, sent: SentMessage, outcome: PromptOutcome, steerOnly: boolean): void {
  const { pending } = sent;
  // The composer moved on: what was attached now lives on in the message, its Retry or its held row.
  forgetSentCaptures([...sent.sentIds]);
  if (outcome.kind === 'inserted') {
    host.dispatch({ type: 'local.message.inserted', clientId: pending.clientId });
    host.sendInserted(outcome.messageId, pending.clientId, pending.sendMeta?.delivery === 'steer');
    acceptUnsent(host, pending.unsentId);
  } else if (outcome.kind === 'withdrawn') {
    withdraw(host, sent, outcome);
  } else {
    const refusal = outcome.kind === 'refused' ? sendRefusal(outcome.error) : undefined;
    if (refusal !== undefined && steerOnly) return queueInstead(host, sent);
    // Not sent again by itself: another device may have stopped or removed it meanwhile.
    fail(host, pending, outcome.error, refusal === undefined);
  }
  if (sent.attempt) host.settleAnswered(sent.attempt, pending.deliveryUnknown === true);
}

/** A Stop overtook the send before its prompt was written: it comes back once, as a written one the Stop withdrew. */
export function recoverStopped(host: ChatActionHost, sent: SentMessage, error: StoppedBeforeWrite): void {
  forgetSentCaptures([...sent.sentIds]);
  // Files not uploaded yet exist only in its bubble: a held row would lose them, so it fails there for Retry.
  if (sent.uploadItems.length > 0 && !sent.pending.attachmentIds?.length) return fail(host, sent.pending, error);
  withdraw(host, sent, { kind: 'withdrawn', reason: 'session_cancel', error });
}

function withdraw(host: ChatActionHost, sent: SentMessage, outcome: Extract<PromptOutcome, { kind: 'withdrawn' }>) {
  const { pending } = sent;
  const { reason, draft } = outcome;
  const intended = INTENDED.has(reason);
  // A draft's first message goes back to the draft, through the failure its composer offers to restore.
  if (
    !intended &&
    pending.unsentId &&
    !getUnsent(pending.unsentId)?.existingSession &&
    (draft === undefined || draft.content === pending.text)
  ) {
    return fail(host, pending, outcome.error);
  }
  host.dispatch({ type: 'local.message.reconciled', clientId: pending.clientId });
  if (!intended) keepDraft(draft?.messageId ?? pending.clientId, pending.text, getUnsent(pending.unsentId)?.draft);
  dropUnsent(pending.unsentId);
  if (!intended) giveBack(host, sent, draft);
}

function fail(host: ChatActionHost, pending: PendingUserMessage, error: unknown, deliveryUnknown = false): void {
  host.dispatch({
    type: 'local.message.failed',
    clientId: pending.clientId,
    error,
    stage: 'send',
    pending,
    retainAttachments: true,
    ...(deliveryUnknown && { deliveryUnknown }),
  });
  failUnsent(pending.unsentId, error);
  reportUnsent(pending.unsentId);
}

/** Not sent: back in the composer's queue, where it stood. */
function giveBack(host: ChatActionHost, { pending }: SentMessage, draft?: PromptDraft): void {
  const chat = host.getState().chatConfig;
  const { attachmentIds } = pending;
  const row = draft
    ? heldRow(draft)
    : {
        messageId: pending.clientId,
        content: pending.text,
        ...(attachmentIds?.length && { attachmentIds: [...attachmentIds] }),
        timestamp: new Date(pending.createdAt).toISOString(),
      };
  useHeldQueue
    .getState()
    .hold(host.getDaemonId(), row, { temporary: chat?.temporary === true, projectId: chat?.projectId });
}

/** The daemon's copy, under its queue row's id: one withdrawn prompt is one held row, wherever it is given back. */
function heldRow({ messageId, content, attachmentIds, timestamp }: PromptDraft) {
  return { messageId, content, ...(attachmentIds?.length && { attachmentIds: [...attachmentIds] }), timestamp };
}

/** The agent could not take the steer: it is held for the next turn instead, under a new key. */
function queueInstead(host: ChatActionHost, sent: SentMessage): void {
  const sendMeta: PromptSendMeta = { ...sent.pending.sendMeta };
  delete sendMeta.delivery;
  const pending: KeyedPending = {
    ...sent.pending,
    sendMeta,
    idempotencyKey: crypto.randomUUID(),
    ...(host.showsQueue() && { queueing: true }),
  };
  host.dispatch({ type: 'local.message.queued', pending });
  if (pending.attachmentIds?.length) {
    mfToast.info('Message queued', {
      description: 'The agent couldn’t steer this message with attachments. It will send when the agent is ready.',
    });
  }
  submitSend(host, { ...sent, pending }).catch((error: unknown) =>
    error instanceof StoppedBeforeWrite
      ? recoverStopped(host, { ...sent, pending }, error)
      : fail(host, pending, error),
  );
}

/** A held row whose prompt is written leaves the store; one that does not go in comes back where it stood, as the daemon last queued it. */
export function followHeld(chatId: string, row: HeldMessage, submission: PromptSubmission): void {
  void submission.outcome.then((outcome) => {
    if (outcome.kind === 'inserted' || (outcome.kind === 'withdrawn' && INTENDED.has(outcome.reason))) return;
    const refused = outcome.kind === 'refused' ? sendRefusal(outcome.error) : undefined;
    if (refused !== undefined) {
      console.warn('[chat] held message refused', {
        chatId,
        messageId: row.messageId,
        raw: sendErrorMessage(outcome.error),
      });
    }
    const draft = outcome.kind === 'withdrawn' ? outcome.draft : undefined;
    useHeldQueue.getState().hold(chatId, draft ? heldRow(draft) : row, {
      timestamp: row.timestamp,
      temporary: row.unsaved === true,
      projectId: row.projectId,
      ...(!draft && { idempotencyKey: submission.key }),
      ...(refused !== undefined ? { refused } : outcome.kind !== 'withdrawn' && { unconfirmed: true }),
    });
  });
}
