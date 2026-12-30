import { searchItemId } from '@qlan-ro/mainframe-client-core/transcript/find/search-item';
import { userMessageWireId } from '@qlan-ro/mainframe-client-core/transcript/view-model/entity-key';
import type { MainframeMessageMeta } from '@qlan-ro/mainframe-client-core/transcript/view-model/message-meta';
import { mergeOrderedRecords } from '@qlan-ro/mainframe-client-core/transcript/view-model/merge-ordered-records';
import type { TranscriptMessage } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import type {
  NativePartSource,
  PartSources,
} from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-presentation';
import type { TurnItemMeta } from '@qlan-ro/mainframe-types';

export function mergeResumedRecords(
  saved: readonly TranscriptMessage[] = [],
  live: readonly TranscriptMessage[],
): readonly TranscriptMessage[] {
  return mergeOrderedRecords(saved, live);
}

type Part = TranscriptMessage['content'][number];
interface Entry {
  key: string;
  part: Part;
  partKey: string | undefined;
  sources: readonly NativePartSource[] | undefined;
  turn: TurnItemMeta | undefined;
}

const metaOf = (message: TranscriptMessage) => message.metadata?.custom?.mainframe as MainframeMessageMeta | undefined;

/**
 * A copy's parts under stable ids: a tool call by its call id, a text block by
 * its item and its place among that item's blocks. `null` when a part has
 * neither (reasoning, an image), so the copies cannot be joined part by part.
 */
function entriesOf(message: TranscriptMessage): Entry[] | null {
  const counts = new Map<string, number>();
  const entries: Entry[] = [];
  for (const [index, part] of (message.content as readonly Part[]).entries()) {
    const itemId = part.type === 'text' ? searchItemId(part) : undefined;
    const id = part.type === 'tool-call' ? `call:${part.toolCallId}` : itemId && `text:${itemId}`;
    if (!id) return null;
    const seen = counts.get(id) ?? 0;
    counts.set(id, seen + 1);
    const meta = metaOf(message);
    entries.push({
      key: `${id}#${seen}`,
      part,
      partKey: meta?.partKeys?.[index],
      sources: meta?.partSources?.[index],
      turn: meta?.partTurns?.[index],
    });
  }
  return entries;
}

/** `entries` as `base`'s parts, the part-key, part-source and turn-stamp tables rebuilt for their new places. */
function withParts(base: TranscriptMessage, entries: readonly Entry[]): TranscriptMessage {
  const sources: Record<number, readonly NativePartSource[]> = {};
  entries.forEach(({ sources: found }, index) => {
    if (found) sources[index] = found;
  });
  const { partSources: _stale, partTurns: _staleTurns, partKeys: _staleKeys, ...meta } = metaOf(base) ?? {};
  void [_stale, _staleTurns, _staleKeys];
  const mainframe = {
    ...meta,
    ...(entries.every(({ partKey }) => partKey) && { partKeys: entries.map(({ partKey }) => partKey!) }),
    ...(Object.keys(sources).length > 0 && { partSources: sources as PartSources }),
    ...(entries.some(({ turn }) => turn) && { partTurns: entries.map(({ turn }) => turn) }),
  };
  return {
    ...base,
    content: entries.map(({ part }) => part),
    metadata: { ...base.metadata, custom: { ...base.metadata.custom, mainframe } },
  } as TranscriptMessage;
}

/** The part of `part` that one source wrote, a text named as that source's own page names it. */
function sourcePart(part: Part, { sourceMessageId, startUtf16, endUtf16 }: NativePartSource): Part {
  if (part.type !== 'text' && part.type !== 'reasoning') return part;
  const text = part.text.slice(startUtf16, endUtf16);
  if (part.type === 'reasoning') return { ...part, text };
  return { ...part, text, providerMetadata: { mainframe: { itemId: userMessageWireId(sourceMessageId) } } };
}

function splitBySource(message: TranscriptMessage): TranscriptMessage[] | null {
  const meta = metaOf(message);
  const steps = new Map<string, Entry[]>();
  for (const [index, part] of (message.content as readonly Part[]).entries()) {
    const sources = meta?.partSources?.[index];
    if (!sources?.length || sources.some(({ sourceMessageId }) => sourceMessageId === message.id)) return null;
    for (const source of sources) {
      const { sourceMessageId: key, startUtf16: start, endUtf16: end } = source;
      const range = start !== undefined && end !== undefined && { startUtf16: 0, endUtf16: end - start };
      const entry = {
        key,
        part: sourcePart(part, source),
        partKey: meta?.partKeys?.[index],
        sources: [{ ...source, ...range }],
        turn: meta?.partTurns?.[index],
      };
      steps.set(key, [...(steps.get(key) ?? []), entry]);
    }
  }
  return [...steps].map(([id, entries]) => withParts({ ...message, id }, entries));
}

/**
 * A Codex card's live steps share one message where its saved pages give each step its own: the live steps under
 * their pages' ids, without the prompt (no page repeats it). Any other card's steps come back as they are.
 */
export function stepsBySource(live: readonly TranscriptMessage[]): readonly TranscriptMessage[] {
  const split = live.map((message) => (message.role === 'assistant' ? splitBySource(message) : null));
  if (!split.some(Boolean)) return live;
  return live.flatMap((message, index) => split[index] ?? (message.role === 'user' ? [] : [message]));
}

/**
 * One message both copies hold. Settled history is authoritative for every part
 * it has; while the card runs the live copy of a shared part is the newer one.
 * Either way a part only the live copy has fills in after the part before it.
 * Without stable part ids the whole message is chosen: history once settled,
 * else the live copy unless it is the row's cut-down one (fewer parts).
 */
function joinCopies(saved: TranscriptMessage, live: TranscriptMessage, settled: boolean): TranscriptMessage {
  const older = entriesOf(saved);
  const newer = entriesOf(live);
  if (!older || !newer) return settled || live.content.length < saved.content.length ? saved : live;
  const liveByKey = new Map(newer.map((entry) => [entry.key, entry]));
  const joined = older.map((entry) => (settled ? entry : (liveByKey.get(entry.key) ?? entry)));
  const savedKeys = new Set(older.map(({ key }) => key));
  let anchor = -1;
  newer.forEach((entry, index) => {
    const at = joined.findIndex(({ key }) => key === entry.key);
    if (at >= 0) {
      anchor = at;
      return;
    }
    if (anchor < 0) {
      const next = newer.slice(index + 1).find(({ key }) => savedKeys.has(key));
      anchor = next ? joined.findIndex(({ key }) => key === next.key) : joined.length;
    } else anchor += 1;
    joined.splice(anchor, 0, entry);
  });
  const same = (copy: TranscriptMessage) =>
    joined.length === copy.content.length && joined.every(({ part }, index) => part === copy.content[index]);
  if (same(saved)) return saved;
  if (same(live)) return live;
  return withParts(settled ? saved : live, joined);
}

/** What makes two copies of a part the same step state: its text, a call's input, error and whether it has a result. */
function signature(part: Part): string {
  if (part.type === 'tool-call')
    return JSON.stringify([part.toolCallId, part.argsText ?? '', part.isError === true, part.result !== undefined]);
  if (part.type === 'text' || part.type === 'reasoning') return JSON.stringify([part.type, part.text]);
  return part.type === 'image' ? JSON.stringify([part.type, part.image.length]) : part.type;
}

/**
 * True when the saved copy holds everything the live copy shows, part for part
 * (by stable id, or by position from the end when a part has none): the live
 * copy then adds nothing and can go.
 */
export function savedCovers(saved: TranscriptMessage, live: TranscriptMessage): boolean {
  if (saved === live) return true;
  const older = entriesOf(saved);
  const newer = entriesOf(live);
  if (older && newer) {
    const byKey = new Map(older.map(({ key, part }) => [key, signature(part)]));
    return newer.every(({ key, part }) => byKey.get(key) === signature(part));
  }
  const offset = saved.content.length - live.content.length;
  return (
    offset >= 0 && live.content.every((part, index) => signature(part) === signature(saved.content[offset + index]!))
  );
}

/**
 * A running card's saved pages with the steps its row drew live (todo #467),
 * merged by message id, then part by part: `streamed` holds each step's latest
 * live copy in the order the steps arrived, so a step no page holds yet does
 * not go missing. `settled`: the card has ended and its pages were read since.
 */
export function mergeLivePreview(
  saved: readonly TranscriptMessage[],
  streamed: readonly TranscriptMessage[],
  settled = false,
): readonly TranscriptMessage[] {
  const fresh = new Map(streamed.map((message) => [message.id, message]));
  let changed = false;
  const current = saved.map((message) => {
    const live = fresh.get(message.id);
    const joined = live && live !== message ? joinCopies(message, live, settled) : message;
    if (joined !== message) changed = true;
    return joined;
  });
  return mergeOrderedRecords(changed ? current : saved, streamed);
}
