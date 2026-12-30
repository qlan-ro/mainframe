import type { PromptSendMeta } from '@qlan-ro/mainframe-types';
import { NotSentError } from '@qlan-ro/mainframe-client-core';
import type { PromptOutcome, PromptSubmission } from '@qlan-ro/mainframe-client-core/controller/acp-prompt-submissions';
import { buildPendingMessage } from '@qlan-ro/mainframe-client-core/controller/chat-reconcile';
import { refuseIfDirectoryMissing, type ChatActionHost } from './chat-actions';
import { assertLive } from './send-attempt';

/**
 * An ordinary text send under the caller's key. What does not go in leaves no failed message and no held
 * row behind: the caller owns the words then, and is the only one who may send that key again.
 */
export async function sendKeyed(
  host: ChatActionHost,
  text: string,
  key: string,
  meta: PromptSendMeta = {},
): Promise<PromptSubmission> {
  const refused = (error: unknown): PromptSubmission => ({ key, outcome: Promise.resolve({ kind: 'refused', error }) });
  if (refuseIfDirectoryMissing(host)) return refused(new NotSentError('The working directory is missing.'));
  const queueing = host.getState().runState.type === 'running' && host.showsQueue();
  const pending = {
    ...buildPendingMessage(host.getDaemonId(), text, {}, []),
    idempotencyKey: key,
    ...(queueing && { queueing: true as const }),
  };
  host.dispatch({ type: 'local.message.queued', pending });
  host.dispatch({ type: 'run.started', optimistic: true });
  const attempt = host.beginSend();
  host.announceUserSend();
  const settle = (outcome: PromptOutcome): PromptOutcome => {
    if (outcome.kind === 'inserted') host.sendInserted(outcome.messageId, pending.clientId, false);
    else host.dispatch({ type: 'local.message.reconciled', clientId: pending.clientId });
    host.settleAnswered(attempt, outcome.kind === 'uncertain');
    return outcome;
  };
  try {
    await host.load();
    assertLive(attempt.live);
    const submission = await host.sendPrompt(text, meta, key, attempt.live);
    return { key, outcome: submission.outcome.then(settle) };
  } catch (error) {
    // Nothing was written.
    return { key, outcome: Promise.resolve(settle({ kind: 'refused', error })) };
  }
}
