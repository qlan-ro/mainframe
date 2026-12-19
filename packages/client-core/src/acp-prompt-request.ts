import {
  MAINFRAME_META_NAMESPACE,
  TURN_CONTEXT_MAX_BYTES,
  type PromptDelivery,
  type PromptSendMeta,
  type TurnContext,
} from '@qlan-ro/mainframe-types';
import { NotSentError } from './not-sent-error';
import type { PromptExtensions } from './acp-prompt-client';
import type { KeyedPromptRequest } from './controller/acp-prompt-submissions';

/** The daemon did not advertise attachment ids: it cannot take this send's attachments, so nothing was sent. */
export class AttachmentsNotHonored extends NotSentError {
  constructor() {
    super('This daemon can’t take attachments with a message.');
    this.name = 'AttachmentsNotHonored';
  }
}

/** The private context is over the daemon's limit, so nothing was sent. */
export class TurnContextTooLarge extends NotSentError {
  constructor() {
    super('Private context is over the daemon limit.');
    this.name = 'TurnContextTooLarge';
  }
}

/** Only a daemon that advertised it gets the private context; an older one sends the turn without it. */
function wireTurnContext(context: TurnContext | undefined, honored: boolean): TurnContext | undefined {
  if (!context || !honored) return undefined;
  const fields = [context.globalMemory, context.projectMemory, context.projectInstructions];
  const text = [...fields, ...(context.projectKnowledge ?? [])].join('');
  if (new TextEncoder().encode(text).length > TURN_CONTEXT_MAX_BYTES) throw new TurnContextTooLarge();
  return context;
}

/**
 * The wire delivery for a Steer: `steer_only` when offered, so a steer that cannot land comes back
 * refused and is queued in the open instead of held unseen; else `steer`; else none, which holds it.
 */
export function wireDelivery(
  intent: PromptSendMeta['delivery'],
  offered: readonly PromptDelivery[],
): PromptDelivery | undefined {
  if (intent !== 'steer') return undefined;
  return (['steer_only', 'steer'] as const).find((delivery) => offered.includes(delivery));
}

/** Only the send context the daemon advertised rides the prompt; a plain ACP peer gets text alone. */
export function promptRequest(
  sessionId: string,
  text: string,
  meta: PromptSendMeta,
  extensions: PromptExtensions,
  idempotencyKey: string,
): KeyedPromptRequest {
  if (meta.attachmentIds?.length && !extensions.attachmentIds) throw new AttachmentsNotHonored();
  const delivery = wireDelivery(meta.delivery, extensions.delivery);
  const turnContext = wireTurnContext(meta.turnContext, extensions.turnContext);
  const send: PromptSendMeta = {
    ...(meta.attachmentIds?.length && { attachmentIds: meta.attachmentIds }),
    ...(delivery && { delivery }),
    ...(turnContext && { turnContext }),
  };
  return {
    sessionId,
    prompt: [{ type: 'text', text }],
    idempotencyKey,
    ...(Object.keys(send).length > 0 && { _meta: { [MAINFRAME_META_NAMESPACE]: send } }),
  };
}
