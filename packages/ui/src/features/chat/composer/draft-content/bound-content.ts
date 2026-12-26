/**
 * What a draft carries that belongs to where it would run: preview captures,
 * code annotations, and session mentions, whose text stays as text. The prose,
 * the quotes and the files attached from disk belong to the message.
 */
import { useSessionReferences } from '../sessions/session-reference-store';
import { draftItemsOf, useDraftContent, type DraftItem } from './draft-content-store';

export interface BoundContent {
  readonly items: readonly DraftItem[];
  readonly references: Readonly<Record<string, string>>;
}

export const NOTHING_BOUND: BoundContent = { items: [], references: {} };

export const boundOf = (threadId: string): BoundContent => ({
  items: draftItemsOf(threadId),
  references: useSessionReferences.getState().byThread[threadId] ?? {},
});

export function takeBound(threadId: string): BoundContent {
  const bound = boundOf(threadId);
  useDraftContent.getState().clear(threadId);
  useSessionReferences.getState().clear(threadId);
  return bound;
}

export function putBound(threadId: string, { items, references }: BoundContent): void {
  useDraftContent.getState().restore(threadId, items);
  useSessionReferences.setState((s) => ({
    byThread: { ...s.byThread, [threadId]: { ...references, ...s.byThread[threadId] } },
  }));
}

const count = (n: number, what: string) => (n === 0 ? [] : [`${n} ${what}${n === 1 ? '' : 's'}`]);

/** "2 captures and 1 code note"; empty when there is nothing. `files`: referenced ones. */
export function boundSummary({ items, references }: BoundContent, files = 0): string {
  const parts = [
    ...count(items.filter(({ kind }) => kind === 'capture').length, 'capture'),
    ...count(items.filter(({ kind }) => kind === 'code').length, 'code note'),
    ...count(Object.keys(references).length, 'session mention'),
    ...count(files, 'referenced file'),
  ];
  return parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}
