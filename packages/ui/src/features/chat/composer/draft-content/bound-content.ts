/**
 * What a draft carries that belongs to where it would run: preview captures,
 * code annotations, and session mentions, whose text stays as text. The prose,
 * the quotes and the files attached from disk belong to the message.
 */
import type { DraftCfg } from '@/features/sessions/runtime/draft-config';
import {
  noteSessionKey,
  pendingGroups,
  removePending,
  usePendingNotesStore,
  type PendingGroup,
} from '@/features/editor/inline-comments/pending-notes-store';
import { useSessionReferences } from '../sessions/session-reference-store';
import { draftItemsOf, isOwn, useDraftContent, type DraftItem } from './draft-content-store';

export interface BoundContent {
  readonly pending?: readonly PendingGroup[];
  readonly items: readonly DraftItem[];
  readonly references: Readonly<Record<string, string>>;
}

export const NOTHING_BOUND: BoundContent = { items: [], references: {} };

export const boundOf = (threadId: string, from?: DraftCfg): BoundContent => ({
  items: draftItemsOf(threadId).filter((item) => !isOwn(item)),
  pending: pendingGroups(threadId, from),
  references: useSessionReferences.getState().byThread[threadId] ?? {},
});

export function takeBound(threadId: string, from?: DraftCfg): BoundContent {
  const bound = boundOf(threadId, from);
  useDraftContent.getState().clear(threadId, isOwn);
  removePending(threadId, bound.pending ?? []);
  useSessionReferences.getState().clear(threadId);
  return bound;
}

export function putBound(threadId: string, { items, references, pending }: BoundContent): void {
  for (const { project, notes } of pending ?? [])
    for (const note of notes) usePendingNotesStore.getState().put(noteSessionKey(threadId, project), note);
  useDraftContent.getState().restore(threadId, items, 'below');
  useSessionReferences.setState((s) => ({
    byThread: { ...s.byThread, [threadId]: { ...references, ...s.byThread[threadId] } },
  }));
}

const count = (n: number, what: string) => (n === 0 ? [] : [`${n} ${what}${n === 1 ? '' : 's'}`]);

/** "2 captures and 1 code note"; empty when there is nothing. `files`: referenced ones. */
export function boundSummary({ items, references, pending }: BoundContent, files = 0, task = false): string {
  const extra = pending?.flatMap((group) => group.notes).filter((note) => !items.some((i) => i.id === note.id));
  const parts = [
    ...count(items.filter(({ kind }) => kind === 'capture').length, 'capture'),
    ...count(items.filter(({ kind }) => kind === 'code').length + (extra?.length ?? 0), 'code note'),
    ...count(Object.keys(references).length, 'session mention'),
    ...count(files, 'referenced file'),
    ...count(task ? 1 : 0, 'linked task'),
  ];
  return parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}
