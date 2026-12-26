/**
 * What a draft carries besides files, quotes and text (C14): preview captures
 * and code annotations, with their notes.
 *
 * Keyed and kept like the segments (`segment-store.ts`): in memory, by the aui
 * thread item id, cleared on send and when a draft slot is reused for another
 * new session. Choosing another project for the same draft keeps it.
 */
import { create } from 'zustand';

interface ItemBase {
  selection?: boolean;
  id: string;
  note: string;
}

export interface DraftCapture extends ItemBase {
  kind: 'capture';
  type: 'element' | 'screenshot';
  imageDataUrl: string;
  selector?: string;
  /** The size of the region the user dragged, in page pixels. */
  region?: { w: number; h: number };
}

export interface DraftCodeNote extends ItemBase {
  kind: 'code';
  filePath: string;
  startLine: number;
  endLine: number;
  lineContent: string;
}

export type DraftItem = DraftCapture | DraftCodeNote;
export type NewDraftItem = Omit<DraftCapture, 'id'> | Omit<DraftCodeNote, 'id'>;

interface DraftContentState {
  byThread: Readonly<Record<string, readonly DraftItem[]>>;
  add: (threadId: string, items: readonly NewDraftItem[]) => void;
  /** Puts back items a failed send had taken. */
  restore: (threadId: string, items: readonly DraftItem[]) => void;
  setNote: (threadId: string, itemId: string, note: string) => void;
  remove: (threadId: string, itemId: string) => void;
  removeGroup: (threadId: string, ids: string[]) => () => void;
  clear: (threadId: string) => void;
}

const NO_ITEMS: readonly DraftItem[] = [];

export const useDraftContent = create<DraftContentState>((set) => {
  const update = (threadId: string, change: (items: readonly DraftItem[]) => readonly DraftItem[]) =>
    set((s) => {
      const current = s.byThread[threadId] ?? NO_ITEMS;
      const next = change(current);
      return next === current ? s : { byThread: { ...s.byThread, [threadId]: next } };
    });

  return {
    byThread: {},
    add: (threadId, items) =>
      update(threadId, (current) => [
        ...current,
        ...items.map((item) => ({ ...item, selection: !item.note.trim(), id: crypto.randomUUID() })),
      ]),
    restore: (threadId, items) =>
      update(threadId, (current) => [
        ...items.filter((item) => !current.some((kept) => kept.id === item.id)),
        ...current,
      ]),
    setNote: (threadId, itemId, note) =>
      update(threadId, (current) => current.map((item) => (item.id === itemId ? { ...item, note } : item))),
    remove: (threadId, itemId) => update(threadId, (current) => current.filter((item) => item.id !== itemId)),
    removeGroup: (threadId, ids) => {
      const before = draftItemsOf(threadId);
      const order = before.map((item) => item.id);
      const removed = before.filter((item) => ids.includes(item.id));
      update(threadId, (current) => current.filter((item) => !ids.includes(item.id)));
      return () =>
        update(threadId, (current) => {
          const kept = new Map(current.map((item) => [item.id, item]));
          for (const item of removed) if (!kept.has(item.id)) kept.set(item.id, item);
          return [...order.flatMap((id) => kept.get(id) ?? []), ...current.filter((item) => !order.includes(item.id))];
        });
    },
    clear: (threadId) => update(threadId, (current) => (current.length === 0 ? current : NO_ITEMS)),
  };
});

export function draftItemsOf(threadId: string): readonly DraftItem[] {
  return useDraftContent.getState().byThread[threadId] ?? NO_ITEMS;
}

export function useDraftItems(threadId: string | undefined): readonly DraftItem[] {
  return useDraftContent((s) => (threadId ? (s.byThread[threadId] ?? NO_ITEMS) : NO_ITEMS));
}

// ── Captures a send has taken ────────────────────────────────────────────────

/**
 * A capture leaves as an image attachment, which has nowhere to keep its note
 * and selector. Until the send settles the capture is kept here by attachment
 * id, so a failed one returns to its draft as the tile it was.
 */
const inFlight = new Map<string, { threadId: string; capture: DraftCapture }>();

export function holdSentCaptures(threadId: string, captures: readonly DraftCapture[]): void {
  for (const capture of captures) inFlight.set(capture.id, { threadId, capture });
}

export function forgetSentCaptures(attachmentIds: readonly string[]): void {
  for (const id of attachmentIds) inFlight.delete(id);
}

/** True when the attachment was a capture and is back in its draft. */
export function restoreSentCapture(attachmentId: string): boolean {
  const held = inFlight.get(attachmentId);
  if (!held) return false;
  useDraftContent.getState().restore(held.threadId, [held.capture]);
  return true;
}
