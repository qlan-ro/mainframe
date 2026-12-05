/**
 * Two copies of a sub-agent's steps, joined: the stream's (what lies above the parent's history
 * floor is missing) and the tab's fetched one (a snapshot). A sub-agent's steps are one message
 * whose parts are the steps, so the join is part by part, by the keys the converter gave them
 * (`partKeys`). The part-source and turn-stamp tables are rebuilt for the joined parts, for
 * readers that look a part's source or stamp up by its position.
 */
import type { TranscriptMessage } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import type { MainframeMessageMeta } from '@qlan-ro/mainframe-client-core/transcript/view-model/message-meta';
import type {
  NativePartSource,
  PartSources,
} from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-presentation';
import type { TurnItemMeta } from '@qlan-ro/mainframe-types';

type Part = TranscriptMessage['content'][number];
interface Entry {
  part: Part;
  key: string;
  sources: readonly NativePartSource[] | undefined;
  turn: TurnItemMeta | undefined;
}

const metaOf = (message: TranscriptMessage) => message.metadata?.custom?.mainframe as MainframeMessageMeta | undefined;

function entriesOf(message: TranscriptMessage): Entry[] | null {
  const meta = metaOf(message);
  const parts = message.content as readonly Part[];
  if (!meta?.partKeys || meta.partKeys.length !== parts.length) return null;
  return parts.map((part, index) => ({
    part,
    key: meta.partKeys![index]!,
    sources: meta.partSources?.[index],
    turn: meta.partTurns?.[index],
  }));
}

function join(fetched: TranscriptMessage, live: TranscriptMessage): TranscriptMessage {
  const older = entriesOf(fetched);
  const newer = entriesOf(live);
  if (!older || !newer || live.role !== 'assistant') return live;
  const liveByKey = new Map(newer.map((entry) => [entry.key, entry]));
  const joined = older.map((entry) => liveByKey.get(entry.key) ?? entry);
  // A part only the stream has goes right after the part before it in the stream.
  // With no shared part before it, it goes before the stream's next shared part
  // (the fetch may have been cut to the newest steps), or last if none is shared.
  const fetchedKeys = new Set(older.map(({ key }) => key));
  let anchor = -1;
  newer.forEach((entry, index) => {
    const at = joined.findIndex(({ key }) => key === entry.key);
    if (at >= 0) {
      anchor = at;
      return;
    }
    if (anchor < 0) {
      const next = newer.slice(index + 1).find(({ key }) => fetchedKeys.has(key));
      const before = next ? joined.findIndex(({ key }) => key === next.key) : -1;
      anchor = before >= 0 ? before : joined.length;
    } else {
      anchor += 1;
    }
    joined.splice(anchor, 0, entry);
  });
  const sources: Record<number, readonly NativePartSource[]> = {};
  joined.forEach(({ sources: found }, index) => {
    if (found) sources[index] = found;
  });
  const { partSources: _stale, partTurns: _staleTurns, ...meta } = metaOf(live)!;
  void [_stale, _staleTurns];
  return {
    ...live,
    content: joined.map(({ part }) => part),
    metadata: {
      ...live.metadata,
      custom: {
        ...live.metadata.custom,
        mainframe: {
          ...meta,
          partKeys: joined.map(({ key }) => key),
          ...(Object.keys(sources).length > 0 && { partSources: sources as PartSources }),
          ...(joined.some(({ turn }) => turn) && { partTurns: joined.map(({ turn }) => turn) }),
        },
      },
    },
  } as TranscriptMessage;
}

/** The steps of both copies, in order: the stream's where it has a step, the fetched copy's for the rest. */
export function mergeSteps(
  fetched: readonly TranscriptMessage[] = [],
  live: readonly TranscriptMessage[] = [],
): readonly TranscriptMessage[] {
  if (fetched.length === 0) return live;
  if (live.length === 0) return fetched;
  const liveById = new Map(live.map((step) => [step.id, step]));
  const known = new Set(fetched.map((step) => step.id));
  const merged = fetched.map((step) => {
    const current = liveById.get(step.id);
    return current ? join(step, current) : step;
  });
  return [...merged, ...live.filter((step) => !known.has(step.id))];
}
