/**
 * Logical prompt submissions under the ACP v2 prompt lifecycle. One idempotency key per submission,
 * a new JSON-RPC id per attempt. An attempt whose connection ends is sent again with the same key once
 * `resend()` runs on a resumed connection, unless a duplicate would matter and cannot be ruled out.
 */
import type { PromptRequest, PromptResponse, PromptWithdrawal } from '@qlan-ro/mainframe-types';
import { NotSentError } from '../not-sent-error';
import { PromptConnectionLost, promptWithdrawal } from '../acp-prompt-client';

export type PromptOutcome =
  | { readonly kind: 'inserted'; readonly messageId: string }
  /** Answered `-32800`: certainly not inserted. */
  | { readonly kind: 'withdrawn'; readonly reason: PromptWithdrawal | 'unknown'; readonly error: unknown }
  /** Any other error answer, or never written: certainly not inserted. */
  | { readonly kind: 'refused'; readonly error: unknown }
  /** Written, then its connection ended, and it is not sent again: it may be inserted. */
  | { readonly kind: 'uncertain'; readonly error: unknown };

/** `reconnecting`: the last attempt's connection ended; `resend()` sends it again. */
export type PromptProgress = 'waiting' | 'reconnecting' | 'settled';

export interface PromptSender {
  start(request: PromptRequest): Promise<PromptResponse>;
}

export type KeyedPromptRequest = PromptRequest & { idempotencyKey: string };

export interface PromptSubmission {
  readonly key: string;
  readonly progress: PromptProgress;
  readonly outcome: Promise<PromptOutcome>;
}

class Submission implements PromptSubmission {
  progress: PromptProgress = 'waiting';
  /** An attempt reached a socket: the agent may have it. */
  reached = false;
  attempt: Promise<PromptResponse> | null = null;
  readonly outcome: Promise<PromptOutcome>;
  settle!: (outcome: PromptOutcome) => void;

  constructor(
    readonly request: KeyedPromptRequest,
    readonly resendable: boolean,
  ) {
    this.outcome = new Promise((resolve) => {
      this.settle = (outcome) => {
        if (this.progress === 'settled') return;
        this.progress = 'settled';
        resolve(outcome);
      };
    });
  }

  get key(): string {
    return this.request.idempotencyKey;
  }
}

/** What one attempt's rejection says of its submission. */
function failureOf(error: unknown): PromptOutcome | 'lost' | 'unsent' {
  if (error instanceof PromptConnectionLost) return 'lost';
  if (error instanceof NotSentError) return 'unsent';
  const reason = promptWithdrawal(error);
  if (reason !== undefined) return { kind: 'withdrawn', reason, error };
  // An answer that is not an error object, such as a reply without `messageId`, says nothing certain.
  const answered = typeof (error as { code?: unknown } | null)?.code === 'number';
  return answered ? { kind: 'refused', error } : { kind: 'uncertain', error };
}

export class PromptSubmissions {
  private readonly open = new Set<Submission>();

  constructor(private readonly sender: () => PromptSender) {}

  /** Writes the first attempt. Throws `NotSentError`, with nothing left pending, when there is no connection. */
  submit(request: KeyedPromptRequest, options: { resendable: boolean }): PromptSubmission {
    const submission = new Submission(request, options.resendable);
    this.attempt(submission, this.sender());
    this.open.add(submission);
    void submission.outcome.then(() => this.open.delete(submission));
    return submission;
  }

  /** Sends every attempt its connection lost again, with the same key. Call once the session is resumed on a new connection. */
  resend(): void {
    for (const submission of this.open) {
      if (submission.progress !== 'reconnecting') continue;
      try {
        this.attempt(submission, this.sender());
      } catch (error) {
        if (!(error instanceof NotSentError)) throw error;
      }
    }
  }

  /** Nothing will resume them: what waits for a connection may or may not be inserted. */
  dispose(): void {
    for (const submission of this.open) {
      if (submission.progress !== 'reconnecting') continue;
      submission.settle({ kind: 'uncertain', error: new PromptConnectionLost() });
    }
  }

  get pending(): readonly PromptSubmission[] {
    return [...this.open];
  }

  private attempt(submission: Submission, sender: PromptSender): void {
    const attempt = sender.start(submission.request);
    submission.attempt = attempt;
    submission.progress = 'waiting';
    attempt.then(
      (response) => submission.settle({ kind: 'inserted', messageId: response.messageId }),
      (error: unknown) => {
        if (submission.attempt === attempt) this.fail(submission, error);
      },
    );
  }

  private fail(submission: Submission, error: unknown): void {
    const failure = failureOf(error);
    if (typeof failure !== 'string') return submission.settle(failure);
    if (failure === 'lost') submission.reached = true;
    if (!submission.reached) return submission.settle({ kind: 'refused', error });
    if (submission.resendable) submission.progress = 'reconnecting';
    else submission.settle({ kind: 'uncertain', error });
  }
}
