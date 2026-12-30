/**
 * What a draft carries besides its text and files: captures, code, quotes, and
 * the notes on the cards that live elsewhere (files, the referenced file, the task).
 *
 * In memory, by the aui thread item id, cleared on send and when a draft slot is
 * reused for another new session. A move takes checkout-specific items out for Undo.
 */
import { create } from 'zustand';
import type { SessionPlace } from '@qlan-ro/mainframe-client-core/api/session-link';

interface ItemBase {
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
  locationState?: 'here' | 'changed' | 'gone';
  anchor?: { source: string; startLine: number; endLine: number };
  kind: 'code';
  filePath: string;
  startLine: number;
  endLine: number;
  lineContent: string;
}

/** The session a quote was copied in. The message says so to the agent too. */
export interface QuoteOrigin {
  title: string;
  /** None when the link would not open here: the session is on another worker. */
  place?: SessionPlace;
  at?: number;
}

export interface DraftQuote extends ItemBase {
  kind: 'quote';
  quote: string;
  /** Where it is from: "From the reply at 11:27 PM". */
  source?: string;
  /** A reply's own markdown, which the card shows as plain text. Sent as it is. */
  markdown?: boolean;
  from?: QuoteOrigin;
  /** The app the text was selected in, empty when unknown. Only there for a text from another app. */
  app?: string;
}

/** The note on a card whose content another store holds. Its id is that content's. */
export interface DraftNote extends ItemBase {
  kind: 'note';
  on: 'file' | 'reference' | 'task';
  name: string;
}

export type DraftItem = DraftCapture | DraftCodeNote | DraftQuote | DraftNote;
export type NewDraftItem = Omit<DraftCapture, 'id'> | Omit<DraftCodeNote, 'id'> | Omit<DraftQuote, 'id'>;
export type NoteTarget = Pick<DraftNote, 'on' | 'id' | 'name'>;

/** Quotes and notes on files belong to the message. The rest belongs to where it would run. */
export const isOwn = (item: DraftItem): boolean =>
  item.kind === 'quote' || (item.kind === 'note' && item.on === 'file');

interface DraftContentState {
  byThread: Readonly<Record<string, readonly DraftItem[]>>;
  /** The last thing picked without words, whose note opens at once. */
  picked?: string;
  /** `quiet`: the person did not pick it, so its note stays closed. */
  add: (threadId: string, items: readonly NewDraftItem[], quiet?: boolean) => void;
  /** Puts back items a failed send had taken. */
  restore: (threadId: string, items: readonly DraftItem[], place?: 'above' | 'below') => void;
  locate: (
    threadId: string,
    id: string,
    position: { state: 'here' | 'gone' | 'changed'; startLine: number; endLine: number },
  ) => void;
  setNote: (threadId: string, itemId: string, note: string) => void;
  /** The note on a file, the referenced file or the task. An empty one goes. */
  noteOn: (threadId: string, target: NoteTarget, note: string) => void;
  /** Its file was added again. */
  adopt: (threadId: string, itemId: string, fileId: string) => void;
  remove: (threadId: string, itemId: string) => void;
  /** Answers with its undo, which is false once the message it was in has been sent, closed or moved. */
  removeGroup: (threadId: string, ids: string[]) => () => boolean;
  clear: (threadId: string, keep?: (item: DraftItem) => boolean) => void;
}

const NO_ITEMS: readonly DraftItem[] = [];
/** How often a thread's items were taken, also when it had none. */
const clears = new Map<string, number>();

function update(threadId: string, change: (items: readonly DraftItem[]) => readonly DraftItem[]) {
  useDraftContent.setState((s) => {
    const current = s.byThread[threadId] ?? NO_ITEMS;
    const next = change(current);
    return next === current ? s : { byThread: { ...s.byThread, [threadId]: next } };
  });
}
export const useDraftContent = create<DraftContentState>(() => ({
  byThread: {},
  add: (threadId, items, quiet) => {
    const added = items.map((item) => ({ ...item, id: crypto.randomUUID() }));
    const last = added[added.length - 1];
    useDraftContent.setState({ picked: !quiet && last && !last.note.trim() ? last.id : undefined });
    update(threadId, (current) => [...current, ...added]);
  },
  restore: (threadId, items, place = 'above') =>
    update(threadId, (current) => {
      const back = items.filter((item) => !current.some((kept) => kept.id === item.id));
      return place === 'above' ? [...back, ...current] : [...current, ...back];
    }),
  locate: (threadId, id, { state, startLine, endLine }) =>
    update(threadId, (current) => {
      const item = current.find((item) => item.id === id);
      if (
        !item ||
        item.kind !== 'code' ||
        ((item.locationState ?? 'here') === state && item.startLine === startLine && item.endLine === endLine)
      )
        return current;
      return current.map((row) => (row === item ? { ...item, startLine, endLine, locationState: state } : row));
    }),
  setNote: (threadId, itemId, note) =>
    update(threadId, (current) => current.map((item) => (item.id === itemId ? { ...item, note } : item))),
  noteOn: (threadId, target, note) =>
    update(threadId, (current) => {
      if (note === '') return current.filter((item) => item.id !== target.id);
      if (!current.some((item) => item.id === target.id)) return [...current, { kind: 'note', ...target, note }];
      return current.map((item) => (item.id === target.id ? { ...item, note } : item));
    }),
  adopt: (threadId, itemId, fileId) =>
    update(threadId, (current) => current.map((item) => (item.id === itemId ? { ...item, id: fileId } : item))),
  remove: (threadId, itemId) => update(threadId, (current) => current.filter((item) => item.id !== itemId)),
  removeGroup: (threadId, ids) => {
    const before = draftItemsOf(threadId);
    const order = before.map((item) => item.id);
    const removed = before.filter((item) => ids.includes(item.id));
    const message = clears.get(threadId);
    update(threadId, (current) => current.filter((item) => !ids.includes(item.id)));
    return () => {
      if (clears.get(threadId) !== message) return false;
      update(threadId, (current) => {
        const kept = new Map(current.map((item) => [item.id, item]));
        for (const item of removed) if (!kept.has(item.id)) kept.set(item.id, item);
        return [...order.flatMap((id) => kept.get(id) ?? []), ...current.filter((item) => !order.includes(item.id))];
      });
      return true;
    };
  },
  clear: (threadId, keep = () => false) => {
    clears.set(threadId, (clears.get(threadId) ?? 0) + 1);
    update(threadId, (current) => (current.every(keep) ? current : current.filter(keep)));
  },
}));

export function draftItemsOf(threadId: string): readonly DraftItem[] {
  return useDraftContent.getState().byThread[threadId] ?? NO_ITEMS;
}

export function useDraftItems(threadId: string | undefined): readonly DraftItem[] {
  return useDraftContent((s) => (threadId ? (s.byThread[threadId] ?? NO_ITEMS) : NO_ITEMS));
}
