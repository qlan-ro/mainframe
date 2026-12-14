/**
 * Logical prompt submissions under the ACP v2 prompt lifecycle. One idempotency key per submission,
 * a new JSON-RPC id per attempt. An attempt whose connection ends is never sent again on its own: the
 * agent may have inserted it, may still hold it, or may have withdrawn it for a Stop or a removal on
 * another device, which leaves its key unused. Only the user's Retry sends it again, under its key.
 */
import type { PromptDraft, PromptRequest, PromptResponse, PromptWithdrawal } from '@qlan-ro/mainframe-types';
import { NotSentError } from '../not-sent-error';
import { PromptConnectionLost, promptCancellation } from '../acp-prompt-client';

export type PromptOutcome =
  | { readonly kind: 'inserted'; readonly messageId: string }
  /** Answered `-32800`: certainly not inserted. `draft`: the daemon's last queued copy, edits included. */
  | {
      readonly kind: 'withdrawn';
      readonly reason: PromptWithdrawal | 'unknown';
      readonly draft?: PromptDraft;
      readonly error: unknown;
    }
  /** Any other error answer, or never written: certainly not inserted. */
  | { readonly kind: 'refused'; readonly error: unknown }
  /** Written, and no answer came: it may be inserted, still held, or withdrawn. */
  | { readonly kind: 'uncertain'; readonly error: unknown };

export interface PromptSender {
  start(request: PromptRequest): Promise<PromptResponse>;
  /** The connection negotiated `queuedPrompts`: a withdrawal's draft is the daemon's. */
  readonly drafts?: boolean;
}

export type KeyedPromptRequest = PromptRequest & { idempotencyKey: string };

export interface PromptSubmission {
  readonly key: string;
  readonly outcome: Promise<PromptOutcome>;
}

/** What the attempt's rejection says of its submission. */
function failureOf(error: unknown, drafts: boolean): PromptOutcome {
  if (error instanceof NotSentError) return { kind: 'refused', error };
  if (error instanceof PromptConnectionLost) return { kind: 'uncertain', error };
  const cancelled = promptCancellation(error);
  if (cancelled !== undefined) {
    const draft = drafts ? cancelled.draft : undefined;
    return { kind: 'withdrawn', reason: cancelled.reason, ...(draft && { draft }), error };
  }
  // An answer that is not an error object, such as a reply without `messageId`, says nothing certain.
  const answered = typeof (error as { code?: unknown } | null)?.code === 'number';
  return answered ? { kind: 'refused', error } : { kind: 'uncertain', error };
}

export class PromptSubmissions {
  /** A Stop being written: a send made meanwhile goes out after it. */
  private stopping: Promise<void> | null = null;

  constructor(private readonly sender: () => PromptSender) {}

  /** Writes the submission's attempt. Throws `NotSentError`, with nothing written, when there is no connection. */
  submit(request: KeyedPromptRequest): PromptSubmission {
    const sender = this.sender();
    const outcome = sender.start(request).then(
      (response): PromptOutcome => ({ kind: 'inserted', messageId: response.messageId }),
      (error: unknown) => failureOf(error, sender.drafts === true),
    );
    return { key: request.idempotencyKey, outcome };
  }

  /** Writes a Stop once, however often it is pressed while one is on its way. */
  async stop(write: () => Promise<void>): Promise<void> {
    await (this.stopping ??= write().finally(() => (this.stopping = null)));
  }

  /** A send made while a Stop is being written goes out after it, so that Stop does not withdraw it. */
  async afterStop(): Promise<void> {
    await this.stopping?.catch(() => {});
  }
}
