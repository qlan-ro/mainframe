import {
  MAINFRAME_META_NAMESPACE,
  TURN_CONTEXT_MAX_BYTES,
  type PromptDelivery,
  type PromptSendMeta,
  type TurnContext,
} from '@qlan-ro/mainframe-types';
import { turnContextBytes } from './turn-context-budget';
import { NotSentError } from './not-sent-error';
import type { PromptExtensions } from './acp-prompt-client';
import type { KeyedPromptRequest } from './controller/acp-prompt-submissions';

/** The daemon did not advertise attachment ids: it cannot take this send's attachments, so nothing was sent. */
export class AttachmentsNotHonored extends NotSentError {
  constructor() {
    super('This worker can’t take attachments with a message.');
    this.name = 'AttachmentsNotHonored';
  }
}

/** The private context is over the daemon's limit, so nothing was sent. */
export class TurnContextTooLarge extends NotSentError {
  constructor() {
    super('Your memory and project knowledge are too long to send with it.');
    this.name = 'TurnContextTooLarge';
  }
}

/** The worker cannot take a referenced file, so nothing was sent. */
export class FileReferenceNotHonored extends NotSentError {
  constructor() {
    super('This worker can’t take a file reference. Update Mainframe on it, then try again.');
    this.name = 'FileReferenceNotHonored';
  }
}

/**
 * Only a daemon that advertised it gets the private context; an older one sends the turn without it.
 * A referenced file is never dropped that way: without support the turn is not sent.
 */
function wireTurnContext(context: TurnContext | undefined, extensions: PromptExtensions): TurnContext | undefined {
  if (context?.fileReference && !(extensions.turnContext && extensions.fileReference))
    throw new FileReferenceNotHonored();
  if (!context || !extensions.turnContext) return undefined;
  if (turnContextBytes(context) > TURN_CONTEXT_MAX_BYTES) throw new TurnContextTooLarge();
  return context;
}

/** A Steer goes out as `steer` where the daemon offers it, else as none, which holds it. */
function wireDelivery(
  intent: PromptSendMeta['delivery'],
  offered: readonly PromptDelivery[],
): PromptDelivery | undefined {
  return intent === 'steer' && offered.includes('steer') ? 'steer' : undefined;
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
  const turnContext = wireTurnContext(meta.turnContext, extensions);
  // A steer can be held by the daemon, and a referenced file must reach the turn it was chosen for.
  const delivery = turnContext?.fileReference ? undefined : wireDelivery(meta.delivery, extensions.delivery);
  const send: PromptSendMeta = {
    ...(meta.attachmentIds?.length && { attachmentIds: meta.attachmentIds }),
    ...(delivery && { delivery }),
    ...(turnContext && { turnContext }),
    ...(meta.readOnly && { readOnly: true }),
  };
  return {
    sessionId,
    prompt: [{ type: 'text', text }],
    idempotencyKey,
    ...(Object.keys(send).length > 0 && { _meta: { [MAINFRAME_META_NAMESPACE]: send } }),
  };
}
