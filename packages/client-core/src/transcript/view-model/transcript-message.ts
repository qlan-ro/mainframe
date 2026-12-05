/**
 * The transcript's own message model: what the turn builder, the rows, Find, the gates, the
 * session panel and the sub-agent tabs read. Mainframe owns these types; assistant-ui's message
 * types appear only in the bridge (`aui-bridge.ts`), which converts in both directions for what
 * assistant-ui still owns (the external-store runtime, the composer, selection and quote, the
 * action bar, markdown).
 *
 * Two shapes, one per stage of the pipeline:
 *  - `TranscriptMessageLike` — what the converter (`convert-acp-item.ts`) and the pending/steered
 *    projections build: parts in item order, status and metadata only where they say something.
 *  - `TranscriptMessage` — the normalized message the transcript reads: blank parts dropped, every
 *    assistant message carrying a status, metadata always present. The bridge produces it.
 *
 * The shapes follow what assistant-ui stores, so its messages read as these types without a cast
 * (the compiler checks that direction). Writing ours back is a re-tag in the bridge, checked part
 * by part but not whole: `aui-bridge.ts` lists what is left unchecked. Nothing here imports it.
 */
import type { MainframeMessageMeta } from './message-meta';

/** A JSON value as the daemon sent it. */
export type JsonValue = null | boolean | number | string | readonly JsonValue[] | JsonObject;

/** A JSON object as the daemon sent it: tool arguments, provider metadata. */
export type JsonObject = { readonly [key: string]: JsonValue };

/** Per-provider metadata a part carries (`mainframe`, `codex`). */
export type PartProviderMetadata = { readonly [provider: string]: JsonObject };

/** Wall-clock timing of a tool call or a reasoning block, epoch milliseconds. */
export interface PartTiming {
  readonly startedAt: number;
  /** Absent while the part runs. */
  readonly completedAt?: number;
}

/** A tool call's own timing. */
export type ToolTiming = PartTiming;

/** How a stored part says it streamed: `running` while the overlay backs it, `complete` once replayed. */
export type PartStreamStatus =
  | { readonly type: 'running' }
  | { readonly type: 'complete' }
  | { readonly type: 'incomplete'; readonly reason: 'cancelled' | 'length' | 'content-filter' | 'other' | 'error' };

/** How a part stands, as streamed or as read off its message (`partStatusOf` in the bridge). */
export type TranscriptPartStatus =
  | { readonly type: 'running' }
  | { readonly type: 'complete' }
  | {
      readonly type: 'incomplete';
      readonly reason: 'cancelled' | 'length' | 'content-filter' | 'other' | 'error' | 'tool-calls';
      readonly error?: unknown;
    }
  | { readonly type: 'requires-action'; readonly reason: 'tool-calls' | 'interrupt' };

/** How an assistant message stands. */
export type TranscriptMessageStatus =
  | { readonly type: 'running' }
  | { readonly type: 'requires-action'; readonly reason: 'tool-calls' | 'interrupt' }
  | { readonly type: 'complete'; readonly reason: 'stop' | 'unknown' }
  | {
      readonly type: 'incomplete';
      readonly reason: 'cancelled' | 'tool-calls' | 'length' | 'content-filter' | 'other' | 'error';
      readonly error?: JsonValue;
    };

/** A message's streaming totals; `totalStreamTime` is the provider's turn duration. */
export interface MessageTiming {
  readonly streamStartTime: number;
  readonly firstTokenTime?: number;
  readonly totalStreamTime?: number;
  readonly tokenCount?: number;
  readonly tokensPerSecond?: number;
  readonly totalChunks: number;
  readonly toolCallCount: number;
}

export interface TranscriptTextPart {
  readonly type: 'text';
  readonly id?: string;
  readonly text: string;
  readonly status?: PartStreamStatus;
  readonly providerMetadata?: PartProviderMetadata;
  readonly parentId?: string;
}

export interface TranscriptReasoningPart {
  readonly type: 'reasoning';
  readonly id?: string;
  readonly text: string;
  readonly status?: PartStreamStatus;
  readonly timing?: PartTiming;
  readonly providerMetadata?: PartProviderMetadata;
  readonly parentId?: string;
}

export interface TranscriptImagePart {
  readonly type: 'image';
  readonly id?: string;
  readonly image: string;
  readonly filename?: string;
  readonly status?: PartStreamStatus;
  readonly providerMetadata?: PartProviderMetadata;
}

export interface TranscriptFilePart {
  readonly type: 'file';
  readonly id?: string;
  readonly data: string;
  readonly mimeType: string;
  readonly filename?: string;
  readonly status?: PartStreamStatus;
  readonly providerMetadata?: PartProviderMetadata;
}

export interface TranscriptToolCallPart {
  readonly type: 'tool-call';
  readonly toolCallId: string;
  readonly toolName: string;
  readonly args: JsonObject;
  /** The args as text; the normalized message always has it, a converted one may not yet. */
  readonly argsText?: string;
  readonly result?: unknown;
  readonly isError?: boolean | undefined;
  readonly isPreliminary?: boolean | undefined;
  readonly artifact?: unknown;
  readonly timing?: ToolTiming;
  readonly providerMetadata?: PartProviderMetadata;
  /** A native approval gate on the call. The daemon's gates ride `extras` instead, so this is read, never set. */
  readonly approval?: {
    readonly approved?: boolean;
    readonly resolution?: 'cancelled' | 'expired';
    readonly [key: string]: unknown;
  };
  /** A sub-agent's own transcript, nested under the call that started it. */
  readonly messages?: readonly TranscriptMessage[];
  readonly parentId?: string;
}

/** Part kinds the daemon never sends; listed so any message assistant-ui holds still reads as ours. */
export interface TranscriptOtherPart {
  readonly type: 'source' | 'data' | 'generative-ui' | 'audio';
  readonly status?: PartStreamStatus;
}

export type TranscriptPart =
  | TranscriptTextPart
  | TranscriptReasoningPart
  | TranscriptImagePart
  | TranscriptFilePart
  | TranscriptToolCallPart
  | TranscriptOtherPart;

/** A part as a row reads it: with the status its message gives it. */
type WithStatus<P> = P extends TranscriptPart ? Omit<P, 'status'> & { readonly status: TranscriptPartStatus } : never;
export type TranscriptPartState = WithStatus<TranscriptPart>;

/** A tool call as a row reads it. */
export type ToolCallPartState = Extract<TranscriptPartState, { type: 'tool-call' }>;

/** A file or capture image a user message carries. */
export interface TranscriptAttachment {
  readonly id: string;
  readonly type: 'image' | 'document' | 'file' | (string & {});
  readonly name: string;
  readonly contentType?: string | undefined;
  readonly content: readonly TranscriptPart[];
  readonly status: { readonly type: 'complete' };
}

export interface TranscriptMetadata {
  /** `mainframe` holds the daemon-derived data (`MainframeMessageMeta`); read it with `messageMeta`. */
  readonly custom: Record<string, unknown>;
  readonly timing?: MessageTiming | undefined;
  /** assistant-ui's stand-in for a reply that has not begun (`placeholder.ts`). */
  readonly isOptimistic?: boolean;
}

interface MessageCommon {
  readonly id: string;
  readonly createdAt: Date;
  readonly content: readonly TranscriptPart[];
  readonly metadata: TranscriptMetadata;
}

export interface TranscriptUserMessage extends MessageCommon {
  readonly role: 'user';
  readonly attachments?: readonly TranscriptAttachment[];
  readonly status?: TranscriptMessageStatus;
}

export interface TranscriptAssistantMessage extends MessageCommon {
  readonly role: 'assistant';
  readonly status: TranscriptMessageStatus;
  readonly attachments?: readonly TranscriptAttachment[];
}

export interface TranscriptSystemMessage extends MessageCommon {
  readonly role: 'system';
  readonly attachments?: readonly TranscriptAttachment[];
  readonly status?: TranscriptMessageStatus;
}

/** One message of the transcript, normalized. */
export type TranscriptMessage = TranscriptUserMessage | TranscriptAssistantMessage | TranscriptSystemMessage;

/** One converted message before normalization: the converter's and the pending projection's output. */
export interface TranscriptMessageLike {
  readonly role: 'assistant' | 'user' | 'system';
  readonly id?: string | undefined;
  readonly createdAt?: Date | undefined;
  /** Parts in order; a bare string is shorthand for one text part. */
  readonly content: string | readonly TranscriptPart[];
  readonly status?: TranscriptMessageStatus | undefined;
  readonly attachments?: readonly TranscriptAttachment[] | undefined;
  readonly metadata?:
    | {
        readonly custom?: Record<string, unknown> | undefined;
        readonly timing?: MessageTiming | undefined;
        readonly isOptimistic?: boolean | undefined;
      }
    | undefined;
}

/** The daemon-derived data a message carries (`message-meta.ts`). */
export const messageMeta = (message: TranscriptMessage | TranscriptMessageLike): MainframeMessageMeta | undefined =>
  message.metadata?.custom?.mainframe as MainframeMessageMeta | undefined;
