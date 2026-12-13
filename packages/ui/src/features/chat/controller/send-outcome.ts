/**
 * What becomes of a send once its prompt is written. Inserted: the bubble goes when the transcript
 * shows the message. Withdrawn by the user (`removed`, `request_cancel`): it goes with nothing kept.
 * Withdrawn otherwise (a Stop, a closed session): its text comes back, a draft's to the draft, any
 * other as a held queue row. Refused or uncertain: the bubble fails and offers Retry.
 */
import type { PromptSendMeta } from '@qlan-ro/mainframe-types';
import { wireDelivery } from '@qlan-ro/mainframe-client-core';
import type { PromptOutcome, PromptSubmission } from '@qlan-ro/mainframe-client-core/controller/acp-prompt-submissions';
import type { PendingUserMessage } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { previewsById, type LocalAttachmentPreview } from '@qlan-ro/mainframe-client-core/controller/local-attachments';
import { mfToast } from '@/lib/toast';
import { forgetSentCaptures } from '../composer/draft-content/draft-content-store';
import { useHeldQueue, type HeldMessage } from '../composer/queue/held-queue-store';
import { reportUnsent } from '../composer/unsent/report-unsent';
import { dropUnsent, failUnsent } from '../composer/unsent/unsent-store';
import type { ChatActionHost } from './chat-actions';
import { sendErrorMessage, sendRefusal } from './describe-send-error';

/** Withdrawals the user asked for: what they removed stays removed. */
const INTENDED = new Set(['removed', 'request_cancel']);

/** A send with the idempotency key every attempt of it carries. */
export type KeyedPending = PendingUserMessage & { readonly idempotencyKey: string };

export interface SentMessage {
  readonly pending: KeyedPending;
  readonly attachmentIds?: readonly string[];
  readonly uploadItems: readonly LocalAttachmentPreview[];
  /** The composer attachments it took, whose preview captures go once it is in. */
  readonly sentIds: readonly string[];
}

export function withAttachments(meta: PromptSendMeta, attachmentIds: readonly string[] | undefined): PromptSendMeta {
  return attachmentIds?.length ? { attachmentIds: [...attachmentIds], ...meta } : meta;
}

/** Writes the send's prompt and follows it to its outcome. Rejects when it cannot be written. */
export async function submitSend(host: ChatActionHost, sent: SentMessage): Promise<void> {
  const { pending, attachmentIds, uploadItems } = sent;
  const meta = withAttachments(pending.sendMeta ?? {}, attachmentIds);
  const submission = await host.sendPrompt(pending.text, meta, pending.idempotencyKey);
  const steerOnly = wireDelivery(meta.delivery, host.promptExtensions().delivery) === 'steer_only';
  // A queue row or a steered turn shows it from here on, with the previews only this window has.
  if (attachmentIds?.length && (pending.queueing || meta.delivery === 'steer')) {
    host.dispatch({ type: 'local.attachments.queued', previews: previewsById(attachmentIds, uploadItems) });
  }
  void submission.outcome.then((outcome) => settle(host, sent, outcome, steerOnly));
}

function settle(host: ChatActionHost, sent: SentMessage, outcome: PromptOutcome, steerOnly: boolean): void {
  const { pending } = sent;
  // The composer moved on: what was attached now lives on in the message, its Retry or its held row.
  forgetSentCaptures([...sent.sentIds]);
  if (outcome.kind === 'inserted') {
    host.sendInserted(outcome.messageId, pending.clientId, pending.sendMeta?.delivery === 'steer');
    return dropUnsent(pending.unsentId);
  }
  const withdrawn = outcome.kind === 'withdrawn';
  // A draft's first message goes back to the draft, through the failure its composer offers to restore.
  if (withdrawn && (INTENDED.has(outcome.reason) || !pending.unsentId)) {
    host.dispatch({ type: 'local.message.reconciled', clientId: pending.clientId });
    if (INTENDED.has(outcome.reason)) return dropUnsent(pending.unsentId);
    return giveBack(host, sent);
  }
  if (outcome.kind === 'refused' && steerOnly && sendRefusal(outcome.error) !== undefined)
    return queueInstead(host, sent);
  fail(host, pending, outcome.error);
}

function fail(host: ChatActionHost, pending: PendingUserMessage, error: unknown): void {
  host.dispatch({
    type: 'local.message.failed',
    clientId: pending.clientId,
    error,
    stage: 'send',
    pending,
    retainAttachments: true,
  });
  failUnsent(pending.unsentId, error);
  reportUnsent(pending.unsentId);
}

/** Not sent: back in the composer's queue, where it stood. */
function giveBack(host: ChatActionHost, { pending, attachmentIds }: SentMessage): void {
  const chat = host.getState().chatConfig;
  const row = {
    messageId: pending.clientId,
    content: pending.text,
    ...(attachmentIds?.length && { attachmentIds: [...attachmentIds] }),
    timestamp: new Date(pending.createdAt).toISOString(),
  };
  useHeldQueue
    .getState()
    .hold(host.getDaemonId(), row, { temporary: chat?.temporary === true, projectId: chat?.projectId });
}

/** The agent could not take the steer: it is held for the next turn instead, under a new key. */
function queueInstead(host: ChatActionHost, sent: SentMessage): void {
  const { delivery: _steer, ...sendMeta } = sent.pending.sendMeta ?? {};
  const { steerAttachmentIds: _uploaded, ...rest } = sent.pending;
  const pending: KeyedPending = {
    ...rest,
    sendMeta,
    idempotencyKey: crypto.randomUUID(),
    ...(host.showsQueue() && { queueing: true }),
  };
  host.dispatch({ type: 'local.message.queued', pending });
  if (sent.attachmentIds?.length) {
    mfToast.info('Message queued', {
      description: 'The agent couldn’t steer this message with attachments. It will send when the agent is ready.',
    });
  }
  submitSend(host, { ...sent, pending }).catch((error: unknown) => fail(host, pending, error));
}

/** A held row whose prompt is written leaves the store; one that does not go in comes back where it stood. */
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
    useHeldQueue.getState().hold(chatId, row, {
      timestamp: row.timestamp,
      temporary: row.unsaved === true,
      projectId: row.projectId,
      ...(refused !== undefined ? { refused } : outcome.kind !== 'withdrawn' && { unconfirmed: true }),
    });
  });
}
