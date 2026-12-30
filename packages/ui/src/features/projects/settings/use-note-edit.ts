import { useEffect, useState } from 'react';
import { showUnsaved } from '../../shared/unsaved-notice';
import { peekDraft, putDraft, saveDraft, useInlineDraft } from './inline-drafts';
import { NoteConflict, type Note } from './use-notes';

const unchanged = (key: string) => {
  const draft = peekDraft(key);
  return !draft || draft.text === draft.base;
};

export type NoteEdit = ReturnType<typeof useNoteEdit>;

/** The one note of a project being changed. */
export function useNoteEdit(projectId: string, update: (note: Note, text: string) => Promise<void>) {
  const key = 'note:' + projectId;
  const draft = useInlineDraft(key);
  /** A note reopened with its unsaved text leaves the focus where it is. */
  const [clicked, setClicked] = useState<string>();
  useEffect(
    () => () => {
      if (unchanged(key)) putDraft(key);
    },
    [key],
  );
  function leaveOther() {
    const other = peekDraft(key);
    if (unchanged(key)) return;
    showUnsaved('The other note wasn’t saved', () => {
      leaveOther();
      setClicked(other?.noteId);
      putDraft(key, other);
    });
  }
  function open(note: Note) {
    leaveOther();
    setClicked(note.id);
    putDraft(key, { noteId: note.id, text: note.text, base: note.text });
  }
  async function save(note: Note, text: string) {
    const base = draft?.base ?? note.text;
    try {
      await saveDraft(key, () => update({ ...note, text: base }, text));
    } catch (error) {
      const current = peekDraft(key);
      if (error instanceof NoteConflict && current?.noteId === note.id)
        putDraft(key, { ...current, base: error.previous });
      throw error;
    }
  }
  return {
    draft,
    clicked,
    open,
    save,
    change: (text: string) => draft && putDraft(key, { ...draft, text }),
    cancel: () => putDraft(key),
    restore: (add: () => Promise<void>) => saveDraft(key, add),
  };
}
