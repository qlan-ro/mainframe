/**
 * The ONE place the transcript meets assistant-ui's message types.
 *
 * The transcript reads Mainframe's own model (`transcript-message.ts`). assistant-ui still owns the
 * external-store runtime the composer, selection and quote, and the action bar read the thread
 * from, so the messages cross over here, in both directions:
 *  - `normalizeMessage` / `normalizeMessages` — a converted message → its normalized form (blank
 *    parts dropped, statuses and metadata filled), with presentation sources and part keys
 *    re-indexed past any part the normalizer dropped. assistant-ui's normalizer does the work today;
 *    swapping it is a change to this file only.
 *  - `toAuiRepository` / `toAuiMessages` — Mainframe messages handed to the store, an `ExternalThread`
 *    or a `ReadonlyThreadProvider`. A re-tag: the shapes match field for field.
 *  - `fromAuiMessage` / `fromAuiMessages` — what the store holds, read back as Mainframe messages.
 *    Checked by the compiler, no cast: an assistant-ui message IS one of ours.
 *  - `partStatusOf` — how a part stands, read off its message the way assistant-ui reads it.
 *
 * Nothing outside this module (and the composer, which assistant-ui owns) imports assistant-ui's
 * message types. Reading message data in a component goes through `message-data.ts`.
 */
import { ExportedMessageRepository, type ThreadMessage, type ThreadMessageLike } from '@assistant-ui/react';
import { toMessagePartStatus } from '@assistant-ui/core/internal';
import type { MainframeMessageMeta } from './message-meta';
import type { PartSources } from './transcript-presentation';
import type {
  TranscriptMessage,
  TranscriptMessageLike,
  TranscriptPart,
  TranscriptPartStatus,
} from './transcript-message';

/** The message type assistant-ui's store holds: the generic `useExternalStoreRuntime` is instantiated with. */
export type StoreMessage = ThreadMessage;

/** assistant-ui's messages are ours as they stand: this is the compile-time proof. */
export const fromAuiMessage = (message: ThreadMessage): TranscriptMessage => message;

export const fromAuiMessages = (messages: readonly ThreadMessage[]): readonly TranscriptMessage[] => messages;

/** Ours → assistant-ui's. The shapes match; only nested sub-agent messages differ in name. */
export const toAuiMessages = (messages: readonly TranscriptMessage[]): readonly ThreadMessage[] =>
  messages as unknown as readonly ThreadMessage[];

/** Converted messages, as assistant-ui's own normalizer takes them. */
export const toAuiLikes = (likes: readonly TranscriptMessageLike[]): readonly ThreadMessageLike[] =>
  likes as unknown as readonly ThreadMessageLike[];

const toAuiLike = (like: TranscriptMessageLike): ThreadMessageLike => like as unknown as ThreadMessageLike;

function remapSources(original: TranscriptMessageLike, normalized: TranscriptMessage): TranscriptMessage {
  const meta = normalized.metadata.custom.mainframe as MainframeMessageMeta | undefined;
  const parts = original.content;
  if (
    original.role !== 'assistant' ||
    normalized.role !== 'assistant' ||
    (!meta?.partSources && !meta?.partKeys) ||
    typeof parts === 'string' ||
    parts.length === normalized.content.length
  )
    return normalized;
  const sources: Record<number, PartSources[number]> = {};
  const keys: string[] = [];
  let nextIndex = 0;
  for (const [index, part] of parts.entries()) {
    const count = normalizeOne({ ...original, content: [part] }).content.length;
    if (count === 1 && meta.partSources?.[index]) sources[nextIndex] = meta.partSources[index];
    if (count === 1 && meta.partKeys?.[index] !== undefined) keys[nextIndex] = meta.partKeys[index]!;
    nextIndex += count;
  }
  const aligned = nextIndex === normalized.content.length;
  return {
    ...normalized,
    metadata: {
      ...normalized.metadata,
      custom: {
        ...normalized.metadata.custom,
        mainframe: {
          ...meta,
          ...(meta.partSources && { partSources: aligned ? sources : {} }),
          ...(meta.partKeys && { partKeys: aligned && keys.length === normalized.content.length ? keys : undefined }),
        },
      },
    },
  };
}

function normalizeOne(like: TranscriptMessageLike): TranscriptMessage {
  return fromAuiMessage(ExportedMessageRepository.fromArray([toAuiLike(like)]).messages[0]!.message);
}

/** One converted message → its normalized form, presentation sources re-indexed past any dropped part. */
export function normalizeMessage(like: TranscriptMessageLike): TranscriptMessage {
  return remapSources(like, normalizeOne(like));
}

/** A run of converted messages → the repository assistant-ui imports: one linear thread, sources re-indexed. */
export function normalizeRepository(likes: readonly TranscriptMessageLike[]): ExportedMessageRepository {
  const repository = ExportedMessageRepository.fromArray(toAuiLikes(likes));
  return {
    ...repository,
    messages: repository.messages.map((entry, index) => ({
      ...entry,
      message: remapSources(likes[index]!, fromAuiMessage(entry.message)) as unknown as ThreadMessage,
    })),
  };
}

/** A run of converted messages → normalized, as one thread (ids a message lacks are filled in order). */
export function normalizeMessages(likes: readonly TranscriptMessageLike[]): TranscriptMessage[] {
  return normalizeRepository(likes).messages.map((entry) => fromAuiMessage(entry.message));
}

/** The repository `useExternalStoreRuntime` imports: a linear parent chain in list order. */
export function toAuiRepository(messages: readonly TranscriptMessage[]): ExportedMessageRepository {
  const native = toAuiMessages(messages);
  return {
    messages: native.map((message, index) => ({ parentId: index > 0 ? native[index - 1]!.id : null, message })),
  };
}

/** How a part stands: its own stream status, else what its message's status says of it. */
export function partStatusOf(message: TranscriptMessage, index: number, part: TranscriptPart): TranscriptPartStatus {
  const native = message as unknown as ThreadMessage;
  return toMessagePartStatus(native, index, part as unknown as ThreadMessage['content'][number]);
}
