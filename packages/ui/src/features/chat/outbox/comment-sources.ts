/** The text of the files a draft comments on, which finds each comment's line again. Stored once per file. */
import type { DraftItem } from '../composer/draft-content/draft-content-store';
import type { OutboxRecord } from './record';

export type StoredRecord = OutboxRecord & { readonly sources?: readonly string[] };

/** A file that is longer than what is left of `room` stays out, and its comments keep only their line numbers. */
export function packSources(items: readonly DraftItem[], room: number): { items: DraftItem[]; sources: string[] } {
  const sources: string[] = [];
  let left = room;
  const packed = items.map((item) => {
    if (item.kind !== 'code' || !item.anchor) return item;
    const { source } = item.anchor;
    if (!sources.includes(source)) {
      if (source.length > left) return { ...item, anchor: undefined };
      left -= source.length;
      sources.push(source);
    }
    return { ...item, anchor: { ...item.anchor, source: String(sources.indexOf(source)) } };
  });
  return { items: packed, sources };
}

export function unpackSources({ sources = [], ...record }: StoredRecord): OutboxRecord {
  if (!record.draft) return record;
  const items = record.draft.items.map((item) => {
    if (item.kind !== 'code' || !item.anchor) return item;
    const source = sources[Number(item.anchor.source)];
    return { ...item, anchor: source === undefined ? undefined : { ...item.anchor, source } };
  });
  return { ...record, draft: { ...record.draft, items } };
}
