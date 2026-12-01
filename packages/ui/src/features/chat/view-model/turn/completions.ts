/**
 * Late results: work that outlived the turn which started it and has ended. The
 * daemon stamps each end on the items that carry it, naming the launching call (`TurnItemMeta.completes`): a
 * delegated task's delivered result, a background agent's or command's notification, a Codex sub-agent's completion.
 * The rows read it here by call, so a "Completed" row lands in the turn that started the work, whichever turn is
 * current, and shows once that turn is loaded. Pure.
 */
import type { CompletionStatus, TurnCompletion } from '@qlan-ro/mainframe-types';
import type { TranscriptMessage } from '../transcript-message';
import type { Draft } from './turn-drafts';
import { messageMeta } from './turn-units';
import type { ToolPart } from './types';

export interface Completion {
  readonly status: CompletionStatus;
  /** The launching call, while its message is loaded. */
  readonly part?: ToolPart;
  /** The turn the launching call belongs to, while it is loaded. */
  readonly turnKey?: string;
}

const NONE: ReadonlyMap<string, Completion> = new Map();
const NO_ENDS: readonly TurnCompletion[] = [];

/** The ends a message carries, once each: on its own stamp, or on any of its parts'. */
export function completesOf(message: TranscriptMessage): readonly TurnCompletion[] {
  const meta = messageMeta(message);
  const own = meta?.turn?.completes ?? NO_ENDS;
  const parts = (meta?.partTurns ?? []).flatMap((stamp) => stamp?.completes ?? []);
  if (!parts.length) return own;
  return [...new Map([...own, ...parts].map((end) => [end.call, end])).values()];
}

const sameEnd = (a: TurnCompletion, b: TurnCompletion): boolean =>
  a.call === b.call && a.status === b.status && a.kind === b.kind && a.label === b.label;

/** Whether two lists of ends say the same. */
export const sameCompletes = (a?: readonly TurnCompletion[], b?: readonly TurnCompletion[]): boolean =>
  (a?.length ?? 0) === (b?.length ?? 0) && (a ?? []).every((end, index) => sameEnd(end, b![index]!));

/** What the completions are read from, kept across rebuilds by the turn cache (`turn-cache.ts`). */
export interface CompletionSources {
  /** A message's ends (`completesOf`), the same array while its metadata is. */
  completes(message: TranscriptMessage): readonly TurnCompletion[];
  /** A draft's calls by id, the same map while its turn is. */
  launches(draft: Draft): ReadonlyMap<string, ToolPart>;
  /** The last completions read, kept when nothing in them changed. */
  readonly previous: ReadonlyMap<string, Completion>;
}

const sameCompletion = (a: Completion | undefined, b: Completion): boolean =>
  a !== undefined && a.status === b.status && a.part === b.part && a.turnKey === b.turnKey;

/**
 * Each ended call's end, the latest a loaded message says, with the call itself when it is loaded. The previous map
 * when nothing in it changed, so its readers re-render only when an end does.
 */
export function completionsOf(
  messages: readonly TranscriptMessage[],
  drafts: readonly Draft[],
  sources: CompletionSources,
): ReadonlyMap<string, Completion> {
  const ends = new Map<string, CompletionStatus>();
  for (const message of messages) for (const { call, status } of sources.completes(message)) ends.set(call, status);
  if (!ends.size) return NONE;
  const next = new Map<string, Completion>();
  for (const [call, status] of ends) {
    const draft = drafts.find((candidate) => sources.launches(candidate).has(call));
    const part = draft && sources.launches(draft).get(call);
    next.set(call, part ? { status, part, turnKey: draft.key } : { status });
  }
  const { previous } = sources;
  const kept = previous.size === next.size && [...next].every(([call, end]) => sameCompletion(previous.get(call), end));
  return kept ? previous : next;
}
