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

/** One linking of ends to their launches: what it was read from, and what it found. */
export interface Linked {
  /** Each loaded message's ends that has any, in message order (`completes`). */
  readonly ends: readonly (readonly TurnCompletion[])[];
  /** Each draft's calls by id, in turn order (`launches`). */
  readonly launches: readonly ReadonlyMap<string, ToolPart>[];
  readonly result: ReadonlyMap<string, Completion>;
}

/** What the completions are read from, kept across rebuilds by the turn cache (`turn-cache.ts`). */
export interface CompletionSources {
  /** A message's ends (`completesOf`), the same array while its metadata is. */
  completes(message: TranscriptMessage): readonly TurnCompletion[];
  /** A draft's calls by id, the same map while its calls are the same parts. */
  launches(draft: Draft): ReadonlyMap<string, ToolPart>;
  /** The last linking, kept while its ends and launches are the same objects. */
  readonly linked?: Linked;
}

const same = <T>(a: readonly T[], b: readonly T[]) => a.length === b.length && a.every((value, i) => value === b[i]);

const sameCompletion = (a: Completion | undefined, b: Completion): boolean =>
  a !== undefined && a.status === b.status && a.part === b.part && a.turnKey === b.turnKey;

/** Each ended call's end, the latest given, with its call and turn from the first draft that launched it. */
function link(
  ends: readonly (readonly TurnCompletion[])[],
  drafts: readonly Draft[],
  launches: readonly ReadonlyMap<string, ToolPart>[],
): Map<string, Completion> {
  const statuses = new Map<string, CompletionStatus>();
  for (const list of ends) for (const { call, status } of list) statuses.set(call, status);
  const next = new Map<string, Completion>();
  for (const [call, status] of statuses) next.set(call, { status });
  let open = next.size;
  for (const [index, calls] of launches.entries()) {
    if (!open) break;
    for (const [call, { status, part }] of next)
      if (!part && calls.has(call)) {
        next.set(call, { status, part: calls.get(call)!, turnKey: drafts[index]!.key });
        open--;
      }
  }
  return next;
}

/**
 * Each ended call's end, the latest a loaded message says, with the call itself when it is loaded. A streamed chunk
 * that changes no end and no launch hands back the last linking without reading the turns again; one whose result
 * says the same keeps the previous map, so its readers re-render only when an end does.
 */
export function completionsOf(
  messages: readonly TranscriptMessage[],
  drafts: readonly Draft[],
  sources: CompletionSources,
): Linked {
  const ends: (readonly TurnCompletion[])[] = [];
  for (const message of messages) {
    const list = sources.completes(message);
    if (list.length) ends.push(list);
  }
  if (!ends.length) return { ends, launches: [], result: NONE };
  const launches = drafts.map((draft) => sources.launches(draft));
  const { linked } = sources;
  if (linked && same(linked.ends, ends) && same(linked.launches, launches)) return linked;
  const next = link(ends, drafts, launches);
  const previous = linked?.result ?? NONE;
  const kept = previous.size === next.size && [...next].every(([call, end]) => sameCompletion(previous.get(call), end));
  return { ends, launches, result: kept ? previous : next };
}
