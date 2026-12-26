/**
 * All of a session's Review notes: which have lost their line, and one send
 * for the lot. Lines are checked against the working tree, which is what the
 * agent will read, whatever scope is on screen.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { noteToItem, useTrySendReview } from '@/features/editor/inline-comments/use-review-actions';
import { getWorkingDiff } from '@/lib/api/git';
import type { FileReview } from '@/lib/editor/format-line-comment';
import { mfToast } from '@/lib/toast';
import { locateNote, type NoteLocation } from './locate-note';
import { reviewNotesOf, useReviewNotesStore, useSessionReviewNotes, type ReviewNote } from './review-notes-store';
import type { WorkingChangeFile } from './use-working-changes';

type Texts = ReadonlyMap<string, string>;

export type LocatedNote = ReviewNote & { location: NoteLocation };

const pathsOf = (notes: readonly ReviewNote[]) => [...new Set(notes.map((note) => note.filePath))];

/** A file that could not be read makes no claim about its notes. */
function locate(note: ReviewNote, texts: Texts): LocatedNote {
  const text = texts.get(note.filePath) ?? note.source;
  return { ...note, location: locateNote(note, text) };
}

const TOLD: Record<NoteLocation['state'], string> = {
  here: '',
  changed: '\n\n(This code has changed since the comment was written. The quote is the old code.)',
  gone: '\n\n(This code is no longer in the file.)',
};

function toReviews(notes: readonly LocatedNote[]): FileReview[] {
  return pathsOf(notes)
    .map((filePath) => ({
      filePath,
      items: notes
        .filter((note) => note.filePath === filePath)
        .flatMap(({ location: { state, startLine, endLine }, ...note }) => {
          const item = noteToItem({ ...note, startLine, endLine });
          return item ? [{ ...item, comment: item.comment + TOLD[state] }] : [];
        }),
    }))
    .filter(({ items }) => items.length > 0);
}

interface ReviewNotesOptions {
  session: string;
  port: number;
  projectId: string | undefined;
  chatId: string | undefined;
  draftFolder: string | undefined;
  /** The changed files, a new list on every reload: the notes are checked again then. */
  files: readonly WorkingChangeFile[];
  open: boolean;
}

export interface ReviewNotes {
  notes: readonly LocatedNote[];
  sending: boolean;
  send: () => Promise<void>;
}

export function useReviewNotes({
  session,
  port,
  projectId,
  chatId,
  draftFolder,
  files,
  open,
}: ReviewNotesOptions): ReviewNotes {
  const written = useSessionReviewNotes(session);
  const trySend = useTrySendReview();
  const [texts, setTexts] = useState<Texts>(new Map());
  const [sending, setSending] = useState(false);

  const readTexts = useCallback(
    async (paths: readonly string[]): Promise<Texts> => {
      if (!projectId) return new Map();
      const read = await Promise.all(
        paths.map((path) =>
          getWorkingDiff(port, projectId, path, { chatId, folder: draftFolder }).then(
            (diff) => [[path, diff.modified] as const],
            (err: unknown) => {
              console.warn('[review] could not check the notes of a file', path, err);
              return [];
            },
          ),
        ),
      );
      return new Map(read.flat());
    },
    [port, projectId, chatId, draftFolder],
  );

  const paths = JSON.stringify(pathsOf(written));
  useEffect(() => {
    const noted = JSON.parse(paths) as string[];
    if (!open || noted.length === 0) return;
    let stale = false;
    void readTexts(noted).then((next) => {
      if (!stale) setTexts(next);
    });
    return () => {
      stale = true;
    };
  }, [open, paths, files, readTexts]);

  const send = useCallback(async () => {
    const sent = reviewNotesOf(session);
    setSending(true);
    try {
      const current = await readTexts(pathsOf(sent));
      const outcome = await trySend(toReviews(sent.map((note) => locate(note, current))));
      if (!outcome) return;
      useReviewNotesStore.getState().removeSent(session, sent);
      if (outcome === 'sent') mfToast.success('Sent to the agent');
    } finally {
      setSending(false);
    }
  }, [session, readTexts, trySend]);

  const notes = useMemo(() => written.map((note) => locate(note, texts)), [written, texts]);
  return { notes, sending, send };
}
