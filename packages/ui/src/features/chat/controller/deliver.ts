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
import { givenBack, type OutboxRecord } from '../outbox/record';
import { reportUnsent } from '../outbox/report-unsent';
import type { ChatActionHost } from './chat-actions';
import { sendErrorMessage, sendFailureReason, sendRefusal, sendRemedyOf } from './describe-send-error';
import { keyedMessageId } from './keyed-message-id';
import { assertLive, StoppedBeforeWrite, type SendAttempt } from './send-attempt';

/** Withdrawals a person asked for: what they removed stays removed. */
const INTENDED = new Set(['removed', 'request_cancel']);

export interface Delivery {
  /** Behind a running turn: a queue row shows it. */
  readonly queueing?: boolean;
  readonly remedy?: PromptRemedy;
  /** Of the batch, or the refused steer, it goes out with. */
  readonly attempt?: SendAttempt;
  /** What a retry started from. */
  readonly before?: OutboxRecord;
  /** The reader is at the new message already. */
  readonly quiet?: boolean;
}

function bubbleOf({ id, chat, key, at, message, maybe }: OutboxRecord, queueing = false): PendingUserMessage {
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
  let active = first;
  show(host, first, how.queueing);
  if (!first.queued && !how.attempt) host.dispatch({ type: 'run.started', optimistic: true });
  const attempt = how.attempt ?? host.beginSend();
  if (!how.quiet) host.announceUserSend();
  try {
    if (how.remedy === 'unarchive_native_session') await unarchiveNativeSession(host.getPort(), host.getDaemonId());
    await host.load();
    assertLive(attempt.live);
    if (!isHere(first, host.getDaemonId()) || first.lost?.length) throw new Error('Could not send this message.');
    learnPrivacy(host, first);
    await uploadOnce(host, first);
    assertLive(attempt.live);
    if (!isHere(first, host.getDaemonId())) throw new Error('Another computer was opened before it was sent.');
    const record = change(id, ['sending'], () => ({ written: true, messageId: undefined }), first.token);
    // Removed, or found in the conversation, while it waited.
    if (!record) return host.dispatch({ type: 'local.message.reconciled', clientId: id });
    active = record;
    await write(host, record, attempt, how.queueing);
  } catch (error) {
    if (error instanceof StoppedBeforeWrite) return overtaken(host, active, error, how.before);
    const failed = fail(host, id, error, false, active.token);
    // Whoever pressed Send now says it.
    if (failed && !how.before) reportUnsent(failed);
    throw error;
  }
}

/** A Stop came before the write. A new send comes back like one the Stop withdrew; a retry stays where it was. */
function overtaken(host: ChatActionHost, first: OutboxRecord, error: StoppedBeforeWrite, before?: OutboxRecord): void {
  const { id } = first;
  if (before?.queued) {
    const { state, reason, remedy, stopped } = before;
    change(id, ['sending'], () => ({ state, reason, remedy, stopped, written: undefined }), first.token);
    return;
  }
  const { attachments, attachmentIds } = getRecord(id)?.message ?? {};
  if (!before && (!attachments?.length || attachmentIds?.length)) {
    return withdraw(host, id, { kind: 'withdrawn', reason: 'session_cancel', error });
  }
  const failed = fail(host, id, error, false, first.token);
  if (failed && !before) reportUnsent(failed);
}

function learnPrivacy(host: ChatActionHost, { id, token }: OutboxRecord): void {
  const chat = host.getState().chatConfig;
  if (!chat || getRecord(id)?.temporary === (chat.temporary === true)) return;
  change(
    id,
    ['sending'],
    () => ({ temporary: chat.temporary === true, projectId: chat.projectId ?? undefined }),
    token,
    false,
    true,
  );
}

/** Uploads its files once: every later attempt names the ids recorded here. */
async function uploadOnce(host: ChatActionHost, { id, token, chat }: OutboxRecord): Promise<void> {
  const { attachments = [], attachmentIds: known } = getRecord(id)?.message ?? {};
  if (attachments.length === 0 || known?.length) return;
  const attachmentIds = await uploadAttachments(host.getPort(), chat, [...attachments]);
  if (attachmentIds.length !== attachments.length) throw new Error('Could not upload all the files.');
  change(
    id,
    ['sending'],
    ({ message }) => ({
      message: message && { ...message, attachmentIds },
      fileNames: attachments.map((file) => file.name),
    }),
    token,
    false,
    true,
  );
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
    const refused = outcome.kind === 'refused' && sendRefusal(outcome.error) !== undefined;
    if (refused && steerOnly) return queueInstead(host, record.id, attempt);
    settle(host, record, outcome, refused);
    host.settleAnswered(attempt, record.maybe === true);
  });
}

function settle(host: ChatActionHost, sent: OutboxRecord, outcome: PromptOutcome, refused: boolean): void {
  const { id } = sent;
  const now = getRecord(id);
  if (!now || now.key !== sent.key || now.token || now.state !== 'sending') return;
  if (outcome.kind === 'inserted') {
    host.dispatch({ type: 'local.message.inserted', clientId: id });
    host.sendInserted(outcome.messageId, id, sent.message?.sendMeta?.delivery === 'steer');
    accept(id);
    return;
  }
  if (outcome.kind === 'withdrawn') return withdraw(host, id, outcome);
  // Not sent again by itself: another device may have stopped or removed it meanwhile.
  const failed = fail(host, id, outcome.error, !refused);
  if (failed && !failed.queued) reportUnsent(failed);
}

function fail(
  host: ChatActionHost,
  id: string,
  error: unknown,
  unanswered: boolean,
  token?: symbol,
): OutboxRecord | undefined {
  const failed = change(
    id,
    ['sending'],
    ({ maybe, queued }) => ({
      state: unanswered || maybe ? 'uncertain' : 'failed',
      // A queue row writes "Not sent:" before it.
      reason: (queued ? sendRefusal(error) : undefined) ?? sendFailureReason(error),
      remedy: sendRemedyOf(error),
      written: undefined,
      ...(unanswered && { maybe: true }),
    }),
    token,
  );
  if (!failed) return undefined;
  console.warn('[chat] a message was not confirmed', { chatId: failed.chat, id, raw: sendErrorMessage(error) });
  if (failed.queued) host.dispatch({ type: 'local.message.reconciled', clientId: id });
  else {
    const pending = bubbleOf(failed);
    const stage = pending.attachments?.length && !pending.attachmentIds?.length ? 'upload' : 'send';
    const deliveryUnknown = failed.state === 'uncertain';
    host.dispatch({ type: 'local.message.failed', clientId: id, error, stage, pending, deliveryUnknown });
  }
  return failed;
}

/** Out of the daemon's queue. A Stop's comes back, as the daemon last queued it: edits from any device included. */
function withdraw(host: ChatActionHost, id: string, outcome: Extract<PromptOutcome, { kind: 'withdrawn' }>): void {
  const { reason, draft, error } = outcome;
  const record = getRecord(id);
  const edited = record && draft && givenBack(record, draft);
  if (INTENDED.has(reason)) {
    // The pencil's own withdrawal: the record is on its way to a message box.
    drop(id, ['sending']);
  } else if (record?.first && !edited) {
    const failed = fail(host, id, error, false);
    if (failed) reportUnsent(failed);
    return;
  } else {
    change(id, ['sending'], ({ queued }) => ({
      ...{ state: 'returned', queued: true, stopped: true, bubble: undefined, written: undefined, maybe: undefined },
      ...(draft && { key: crypto.randomUUID(), messageId: draft.messageId }),
      // One sent again from a queue row goes back to where that row stood.
      ...(draft && !queued && { at: Date.parse(draft.timestamp) }),
      ...edited,
    }));
  }
  host.dispatch({ type: 'local.message.reconciled', clientId: id });
}

/** The agent could not take the steer: it is held for the next turn instead, under a new key. */
function queueInstead(host: ChatActionHost, id: string, attempt: SendAttempt): void {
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
  deliver(host, next, { queueing: host.showsQueue(), attempt, quiet: true }).catch((error: unknown) =>
    console.warn('[chat] could not queue a refused steer', { id, error }),
  );
}
