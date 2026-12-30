import {
  MAINFRAME_META_NAMESPACE,
  PromptCancelledSchema,
  PromptCapabilitiesMetaSchema,
  PromptResponseSchema,
  type InitializeResponse,
  type PromptCapabilitiesMeta,
  type PromptDraft,
  type PromptRequest,
  type PromptResponse,
  type PromptWithdrawal,
} from '@qlan-ro/mainframe-types';
import type { RpcConnection } from './acp-rpc-connection';

/** ACP's "request cancelled": the prompt was withdrawn before insertion. */
export const PROMPT_WITHDRAWN = -32800;

/** The attempt's connection closed before its answer: the prompt may or may not be inserted. */
export class PromptConnectionLost extends Error {
  constructor() {
    super('connection closed');
    this.name = 'PromptConnectionLost';
  }
}

export type PromptExtensions = PromptCapabilitiesMeta;

/** A plain ACP peer: no delivery choice, attachment ids or private context. */
export const NO_PROMPT_EXTENSIONS: PromptExtensions = {
  delivery: [],
  attachmentIds: false,
  turnContext: false,
  fileReference: false,
};

function field(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[key] : undefined;
}

/** `capabilities.session.prompt._meta["_mainframe.dev"]` of an `initialize` reply. */
export function parsePromptExtensions(response: InitializeResponse): PromptExtensions {
  const prompt = field(field(response.capabilities, 'session'), 'prompt');
  const parsed = PromptCapabilitiesMetaSchema.safeParse(field(field(prompt, '_meta'), MAINFRAME_META_NAMESPACE));
  return parsed.success ? parsed.data : NO_PROMPT_EXTENSIONS;
}

export interface PromptCancellation {
  readonly reason: PromptWithdrawal | 'unknown';
  readonly draft?: PromptDraft;
}

/** What a `-32800` answer says of the withdrawn prompt; `undefined` for any other failure. */
export function promptCancellation(error: unknown): PromptCancellation | undefined {
  if (field(error, 'code') !== PROMPT_WITHDRAWN) return undefined;
  const parsed = PromptCancelledSchema.safeParse(field(field(error, 'data'), MAINFRAME_META_NAMESPACE));
  if (!parsed.success) return { reason: 'unknown' };
  const { withdrawn, draft } = parsed.data;
  return { reason: withdrawn, ...(draft && { draft }) };
}

/** Why a `-32800` answer withdrew the prompt; `undefined` for any other failure. */
export function promptWithdrawal(error: unknown): PromptWithdrawal | 'unknown' | undefined {
  return promptCancellation(error)?.reason;
}

/** One `session/prompt` attempt, under a new JSON-RPC id. Held prompts answer only at insertion, so it has no deadline. */
export async function startPrompt(connection: RpcConnection, request: PromptRequest): Promise<PromptResponse> {
  const result = await connection.request('session/prompt', request, {
    deadlineMs: null,
    closedError: () => new PromptConnectionLost(),
  });
  return PromptResponseSchema.parse(result);
}

/** The prompt half of a facade client: what the daemon honors in a prompt, and attempts on the live connection. */
export class AcpPrompts {
  private negotiated: PromptExtensions = NO_PROMPT_EXTENSIONS;
  private queueDrafts = false;

  constructor(private readonly connection: () => RpcConnection) {}

  get extensions(): PromptExtensions {
    return this.negotiated;
  }

  /** The connection negotiated `queuedPrompts`, so a withdrawal's draft is the daemon's to give. */
  get drafts(): boolean {
    return this.queueDrafts;
  }

  negotiate(response: InitializeResponse, queuedPrompts: boolean): void {
    this.negotiated = parsePromptExtensions(response);
    this.queueDrafts = queuedPrompts;
  }

  /** Throws `NotSentError` when there is no connection; a write that fails rejects with it. */
  start(request: PromptRequest): Promise<PromptResponse> {
    return startPrompt(this.connection(), request);
  }
}
