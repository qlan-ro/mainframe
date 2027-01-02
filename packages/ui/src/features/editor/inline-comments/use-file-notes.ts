import { useCallback, useMemo, useState } from 'react';
import { useDraftConfig } from '@/features/sessions/runtime/draft-config';
import { useAddToDraft } from '@/features/chat/composer/draft-content/use-add-to-draft';
import { useDraftContent, type DraftCodeNote } from '@/features/chat/composer/draft-content/draft-content-store';
import { createNoteLocator } from '@/features/review/locate-note';
import { useActiveBasesStore } from '@/store/active-bases-store';
import { hasQuestions, useLineQuestionsStore } from '../line-questions/line-questions-store';
import { useMessageComments } from './message-notes';
import { useNoteKey, usePendingNotes, usePendingNotesStore, type PendingNote } from './pending-notes-store';

export interface FileNote {
  id: string;
  startLine: number;
  endLine: number;
  lineContent: string;
  text: string;
  /** Shown on the note's card, such as that its line has changed. */
  notice?: string;
  /** What the message does not have: the whole comment, or the last edit to it. */
  unsent?: 'comment' | 'edit';
}

interface AddNoteParams {
  startLine: number;
  endLine: number;
  lineContent: string;
  /** The text the lines are counted in, when it is newer than the one on screen. */
  source?: string;
}

export interface UseFileNotesResult {
  locateNote: Locator;
  notes: readonly FileNote[];
  addNote: (params: AddNoteParams) => string;
  setText: (id: string, text: string) => void;
  /** False when there is no message to add to, or nothing to add. */
  addToMessage: (id: string) => boolean;
  /** Empties the field: its words went elsewhere. A comment in the message stays as it is there. */
  takeText: (id: string) => void;
  /** A blank note without questions goes when its card closes, and a blank edit leaves the comment as it was. */
  closeNote: (id: string) => void;
  deleteNote: (id: string) => void;
  /** Takes away what was opened and never written; stable for one file and session. */
  dropBlank: () => void;
  getNotesForLine: (line: number) => FileNote[];
}

interface UseFileNotesOptions {
  filePath: string | undefined;
  /** The text on screen, with edits that are not saved. */
  source: string | undefined;
  /** False where that text is not the working tree, so a difference says nothing about the file. */
  sayChanged?: boolean;
}

const CHANGED_NOTICE = 'This code has changed since you wrote the comment.';
const GONE_NOTICE = 'This code is no longer in the file.';

type Locator = ReturnType<typeof createNoteLocator>;

function placed(
  locateNote: Locator,
  note: FileNote,
  anchor: DraftCodeNote['anchor'],
  source: string | undefined,
  sayChanged: boolean,
) {
  if (!anchor || source === undefined) return [note];
  const { state, startLine, endLine } = locateNote(anchor);
  if (state !== 'gone')
    return [{ ...note, startLine, endLine, notice: state === 'changed' && sayChanged ? CHANGED_NOTICE : undefined }];
  if (!note.unsent || !sayChanged) return [];
  // The bar lists only comments in the message, so this one would be out of sight.
  const line = Math.min(startLine, source.split('\n').length);
  return [{ ...note, startLine: line, endLine: line, notice: GONE_NOTICE }];
}

function fileNotes(
  locateNote: Locator,
  { filePath, source, sayChanged = true }: UseFileNotesOptions,
  pending: readonly PendingNote[],
  comments: readonly DraftCodeNote[],
): FileNote[] {
  const typed = pending.filter((note) => note.filePath === filePath);
  const inMessage = new Set(comments.map(({ id }) => id));
  return [
    ...typed.flatMap(({ source: from, ...note }) => {
      const anchor = from === undefined ? undefined : { ...note, source: from };
      return placed(
        locateNote,
        { ...note, unsent: inMessage.has(note.id) ? 'edit' : 'comment' },
        anchor,
        source,
        sayChanged,
      );
    }),
    ...comments
      .filter((note) => note.filePath === filePath && !typed.some(({ id }) => id === note.id))
      .flatMap((note) => placed(locateNote, { ...note, text: note.note }, note.anchor, source, sayChanged)),
  ];
}

/** The key of everything typed about files in the open session. */
export function useNoteSession(): string {
  const { thread } = useMessageComments();
  const projectId = useActiveBasesStore((s) => s.tree?.projectId);
  const setup = useDraftConfig(thread ?? null);
  return useNoteKey(thread, projectId, setup);
}

function useDropBlank(filePath: string | undefined, session: string) {
  return useCallback(() => {
    if (filePath) usePendingNotesStore.getState().removeBlank(session, filePath);
  }, [filePath, session]);
}

function setComment(session: string, id: string, text: string, saved?: DraftCodeNote) {
  const store = usePendingNotesStore.getState();
  if (saved?.note === text) return store.remove(session, id);
  const own = store.bySession[session]?.find((note) => note.id === id);
  if (own) return store.put(session, { ...own, text });
  if (!saved) return;
  const { startLine, endLine, lineContent, anchor } = saved;
  store.put(session, { id, filePath: saved.filePath, startLine, endLine, lineContent, ...anchor, text });
}

/** The comments on one file: those in the message, and what was typed and is not. */
export function useFileNotes(options: UseFileNotesOptions): UseFileNotesResult {
  const { filePath, source, sayChanged } = options;
  const locateNote = useMemo(() => createNoteLocator(source), [source]);
  const { comments, thread } = useMessageComments();
  const session = useNoteSession();
  const pending = usePendingNotes(session);
  const add = useAddToDraft();
  const dropBlank = useDropBlank(filePath, session);
  return useMemo<UseFileNotesResult>(() => {
    const notes = fileNotes(locateNote, { filePath, source, sayChanged }, pending, comments);
    const inMessage = (id: string) => comments.find((note) => note.id === id);
    const typed = (id: string) => usePendingNotesStore.getState().bySession[session]?.find((note) => note.id === id);
    const putBack = (id: string) => usePendingNotesStore.getState().remove(session, id);
    return {
      notes,
      locateNote,
      addNote: (params) => {
        const id = `comment-${crypto.randomUUID()}`;
        usePendingNotesStore.getState().put(session, { source, ...params, id, filePath: filePath ?? '', text: '' });
        return id;
      },
      setText: (id, text) => setComment(session, id, text, inMessage(id)),
      addToMessage: (id) => {
        const note = typed(id);
        if (!note) return true;
        if (!filePath || !note.text.trim()) return false;
        if (thread && inMessage(id)) useDraftContent.getState().setNote(thread, id, note.text);
        else {
          const { startLine, endLine } = notes.find((n) => n.id === id) ?? note;
          const anchor =
            note.source === undefined
              ? undefined
              : { source: note.source, startLine: note.startLine, endLine: note.endLine };
          const { lineContent, text } = note;
          if (!add([{ kind: 'code', filePath, startLine, endLine, lineContent, note: text, anchor }])) return false;
        }
        putBack(id);
        return true;
      },
      takeText: (id) => (inMessage(id) ? putBack(id) : setComment(session, id, '')),
      closeNote: (id) => !typed(id)?.text.trim() && (inMessage(id) || !hasQuestions(id)) && putBack(id),
      deleteNote: (id) => {
        putBack(id);
        useLineQuestionsStore.getState().remove(id);
        if (thread) useDraftContent.getState().remove(thread, id);
      },
      dropBlank,
      getNotesForLine: (line) => notes.filter((note) => line >= note.startLine && line <= note.endLine),
    };
  }, [locateNote, filePath, source, sayChanged, pending, comments, session, thread, add, dropBlank]);
}

export interface UseFileTabNotesResult {
  /** The owned note set; pass to CmEditorWithComments' `model` prop for a Source mode. */
  model: UseFileNotesResult;
  /** Marks a note as the one whose widget should be visible on a non-CM surface. */
  openNote: (id: string) => void;
  /** The note id a non-CM surface should currently render its widget for, if any. */
  openNoteId: string | null;
}

export function useFileTabNotes(options: UseFileNotesOptions): UseFileTabNotesResult {
  const model = useFileNotes(options);
  const [openNoteId, setOpenNoteId] = useState<string | null>(null);
  const openNote = useCallback((id: string) => setOpenNoteId(id), []);
  return { model, openNote, openNoteId };
}
