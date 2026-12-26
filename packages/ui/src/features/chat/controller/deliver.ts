/**
 * One delivery of an outbox record, whatever started it: the composer, a review, Send now, a queue row or the phone.
 * The record is moved on before each step, so an app that ends in between knows how far it got.
 */
import type { PromptRemedy, PromptSendMeta } from '@qlan-ro/mainframe-types';
import { wireDelivery } from '@qlan-ro/mainframe-client-core';
import type { PromptOutcome } from '@qlan-ro/mainframe-client-core/controller/acp-prompt-submissions';
import type { PendingUserMessage } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { previewsById } from '@qlan-ro/mainframe-client-core/controller/local-attachments';
import { uploadAttachments } from '@/lib/api/attachments';
import { unarchiveNativeSession } from '@/lib/api/chats';
import { mfToast } from '@/lib/toast';
import { accept, change, drop, getRecord, isHere } from '../outbox/outbox';
import type { OutboxRecord } from '../outbox/record';
import { reportUnsent } from '../outbox/report-unsent';
import type { ChatActionHost } from './chat-actions';
import { sendFailureReason, sendRefusal, sendRemedyOf } from './describe-send-error';
import { keyedMessageId } from './keyed-message-id';
import { assertLive, StoppedBeforeWrite, type SendAttempt } from './send-attempt';

/** Withdrawals a person asked for: what they removed stays removed. */
const INTENDED = new Set(['removed', 'request_cancel']);

export interface Delivery {
  /** Behind a running turn: a queue row shows it. */
  readonly queueing?: boolean;
  readonly remedy?: PromptRemedy;
  /** Of the batch it goes out with. */
  readonly attempt?: SendAttempt;
}

export function bubbleOf({ id, chat, key, at, message, maybe }: OutboxRecord, queueing = false): PendingUserMessage {
  return {
    ...{ clientId: id, chatId: chat, idempotencyKey: key, createdAt: at, status: 'pending', text: '', ...message },
    ...(queueing && { queueing }),
    ...(maybe && { deliveryUnknown: true }),
  };
}

function show(host: ChatActionHost, record: OutboxRecord, queueing?: boolean): void {
  if (record.queued) return;
  host.dispatch({ type: 'local.message.queued', pending: bubbleOf(record, queueing) });
  if (record.message?.sendMeta?.delivery !== 'steer') return;
  // A steer's queue row can list it before its prompt is answered: the bubble learns the row's id from its key.
  void keyedMessageId(record.chat, record.key).then((messageId) =>
    host.dispatch({ type: 'local.message.keyed', clientId: record.id, messageId }),
  );
}

/** Rejects when the message could not be written; its record says why. */
export async function deliver(host: ChatActionHost, first: OutboxRecord, how: Delivery = {}): Promise<void> {
  const { id } = first;
  show(host, first, how.queueing);
  if (!first.queued) host.dispatch({ type: 'run.started', optimistic: true });
  const attempt = how.attempt ?? host.beginSend();
  host.announceUserSend();
  try {
    if (how.remedy === 'unarchive_native_session') await unarchiveNativeSession(host.getPort(), host.getDaemonId());
    await host.load();
    assertLive(attempt.live);
    learnPrivacy(host, id);
    await uploadOnce(host, id);
    assertLive(attempt.live);
    if (!isHere(first)) throw new Error('Another computer was opened before it was sent.');
    const record = change(id, ['sending'], () => ({ written: true }));
    // Removed, or found in the conversation, while it waited.
    if (!record) return host.dispatch({ type: 'local.message.reconciled', clientId: id });
    await write(host, record, attempt, how.queueing);
  } catch (error) {
    const files = getRecord(id)?.message;
    if (error instanceof StoppedBeforeWrite && (!files?.attachments?.length || files.attachmentIds?.length)) {
      return withdraw(host, id, { kind: 'withdrawn', reason: 'session_cancel', error });
    }
    fail(host, id, error, false);
    if (!(error instanceof StoppedBeforeWrite)) throw error;
  }
}

function learnPrivacy(host: ChatActionHost, id: string): void {
  const chat = host.getState().chatConfig;
  if (!chat || getRecord(id)?.temporary === (chat.temporary === true)) return;
  change(id, ['sending'], () => ({ temporary: chat.temporary === true, projectId: chat.projectId ?? undefined }));
}

/** Uploads its files once: every later attempt names the ids recorded here. */
async function uploadOnce(host: ChatActionHost, id: string): Promise<void> {
  const { attachments = [], attachmentIds: known } = getRecord(id)?.message ?? {};
  if (attachments.length === 0 || known?.length) return;
  const attachmentIds = await uploadAttachments(host.getPort(), host.getDaemonId(), [...attachments]);
  if (attachmentIds.length === 0) return;
  change(id, ['sending'], ({ message }) => ({ message: message && { ...message, attachmentIds } }));
  host.dispatch({ type: 'local.message.uploaded', clientId: id, attachmentIds });
}

async function write(host: ChatActionHost, record: OutboxRecord, attempt: SendAttempt, queueing?: boolean) {
  const { text = '', attachmentIds, attachments = [], sendMeta = {} } = record.message ?? {};
  const meta: PromptSendMeta = attachmentIds?.length ? { attachmentIds: [...attachmentIds], ...sendMeta } : sendMeta;
  const submission = await host.sendPrompt(text, meta, record.key, attempt.live);
  const steerOnly = wireDelivery(meta.delivery, host.promptExtensions().delivery) === 'steer_only';
  // A queue row or a steered turn shows it from here on, with the previews only this window has.
  if (attachmentIds?.length && (queueing || meta.delivery === 'steer')) {
    host.dispatch({ type: 'local.attachments.queued', previews: previewsById(attachmentIds, attachments) });
  }
  void submission.outcome.then((outcome) => {
    settle(host, record, outcome, steerOnly);
    host.settleAnswered(attempt, record.maybe === true);
  });
}

function settle(host: ChatActionHost, sent: OutboxRecord, outcome: PromptOutcome, steerOnly: boolean): void {
  const { id } = sent;
  if (outcome.kind === 'inserted') {
    host.dispatch({ type: 'local.message.inserted', clientId: id });
    host.sendInserted(outcome.messageId, id, sent.message?.sendMeta?.delivery === 'steer');
    accept(id);
    return;
  }
  if (outcome.kind === 'withdrawn') return withdraw(host, id, outcome);
  const refused = outcome.kind === 'refused' && sendRefusal(outcome.error) !== undefined;
  if (refused && steerOnly) return queueInstead(host, id);
  // Not sent again by itself: another device may have stopped or removed it meanwhile.
  fail(host, id, outcome.error, !refused);
}

export function fail(host: ChatActionHost, id: string, error: unknown, unanswered: boolean): void {
  const failed = change(id, ['sending'], ({ maybe }) => ({
    state: unanswered || maybe ? 'uncertain' : 'failed',
    reason: sendFailureReason(error),
    remedy: sendRemedyOf(error),
    written: undefined,
    ...(unanswered && { maybe: true }),
  }));
  if (!failed) return;
  if (failed.queued) host.dispatch({ type: 'local.message.reconciled', clientId: id });
  else {
    const pending = bubbleOf(failed);
    const stage = pending.attachments?.length && !pending.attachmentIds?.length ? 'upload' : 'send';
    const deliveryUnknown = failed.state === 'uncertain';
    host.dispatch({ type: 'local.message.failed', clientId: id, error, stage, pending, deliveryUnknown });
  }
  reportUnsent(failed);
}

/** Out of the daemon's queue. A Stop's comes back, as the daemon last queued it: edits from any device included. */
function withdraw(host: ChatActionHost, id: string, outcome: Extract<PromptOutcome, { kind: 'withdrawn' }>): void {
  const { reason, draft, error } = outcome;
  const record = getRecord(id);
  const edited = draft !== undefined && draft.content !== record?.message?.text;
  if (INTENDED.has(reason)) {
    // The pencil's own withdrawal: the record is on its way to a message box.
    if (record?.state === 'sending') drop(id);
  } else if (record?.first && !edited) {
    return fail(host, id, error, false);
  } else {
    change(id, ['sending'], ({ message }) => ({
      ...{ state: 'returned', queued: true, stopped: true, bubble: undefined, written: undefined, maybe: undefined },
      ...(draft && { key: crypto.randomUUID(), messageId: draft.messageId, at: Date.parse(draft.timestamp) }),
      ...(edited && {
        draft: undefined,
        message: { ...message, text: draft.content, attachments: undefined, attachmentIds: draft.attachmentIds },
      }),
    }));
  }
  host.dispatch({ type: 'local.message.reconciled', clientId: id });
}

/** The agent could not take the steer: it is held for the next turn instead, under a new key. */
function queueInstead(host: ChatActionHost, id: string): void {
  const next = change(id, ['sending'], ({ message }) => ({
    key: crypto.randomUUID(),
    messageId: undefined,
    written: undefined,
    message: message && { ...message, sendMeta: undefined },
  }));
  if (!next) return;
  if (next.message?.attachmentIds?.length) {
    mfToast.info('Trying again without steering', {
      description: 'The agent couldn’t steer this message with attachments, so it waits for its next turn.',
    });
  }
  deliver(host, next, { queueing: host.showsQueue() }).catch((error: unknown) =>
    console.warn('[chat] could not queue a refused steer', { id, error }),
  );
}
