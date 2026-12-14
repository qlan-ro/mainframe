import { MAINFRAME_META_NAMESPACE, type PromptDelivery, type PromptSendMeta } from '@qlan-ro/mainframe-types';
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
  const send: PromptSendMeta = {
    ...(meta.attachmentIds?.length && { attachmentIds: meta.attachmentIds }),
    ...(meta.command && extensions.command && { command: meta.command }),
    ...(delivery && { delivery }),
  };
  return {
    sessionId,
    prompt: [{ type: 'text', text }],
    idempotencyKey,
    ...(Object.keys(send).length > 0 && { _meta: { [MAINFRAME_META_NAMESPACE]: send } }),
  };
}
