import { useDraftContent, useDraftItems, type NoteTarget } from './draft-content-store';

/** The note on a card whose content another store holds. */
export function useNoteOn(threadId: string, target: NoteTarget) {
  const note = useDraftItems(threadId).find((item) => item.id === target.id)?.note ?? '';
  return { note, setNote: (text: string) => useDraftContent.getState().noteOn(threadId, target, text) };
}
