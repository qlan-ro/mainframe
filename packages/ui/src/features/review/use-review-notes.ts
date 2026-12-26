import { useDraftContent, draftItemsOf } from '../chat/composer/draft-content/draft-content-store';
import { useCallback, useEffect, useState } from 'react';
import { useMessageComments } from '../editor/inline-comments/message-notes';
import { getWorkingDiff } from '@/lib/api/git';
import { locateNote, type NoteLocation } from './locate-note';
import type { WorkingChangeFile } from './use-working-changes';

interface ReviewNote {
  id: string;
  filePath: string;
  startLine: number;
  endLine: number;
  lineContent: string;
  text: string;
  source: string;
}

type Texts = ReadonlyMap<string, string>;

export type LocatedNote = ReviewNote & { location: NoteLocation };

const pathsOf = (notes: readonly ReviewNote[]) => [...new Set(notes.map((note) => note.filePath))];

/** A file that could not be read makes no claim about its notes. */
function locate(note: ReviewNote, texts: Texts): LocatedNote {
  const text = texts.get(note.filePath) ?? note.source;
  return { ...note, location: locateNote(note, text) };
}

interface ReviewNotesOptions {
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
}

export function useReviewNotes({ port, projectId, chatId, draftFolder, files, open }: ReviewNotesOptions): ReviewNotes {
  const { comments, thread } = useMessageComments();
  const written = comments.map((c) => ({ ...c, ...c.anchor, source: c.anchor?.source ?? '', text: c.note }));
  const [texts, setTexts] = useState<Texts>(new Map());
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
      if (stale || !thread) return;
      setTexts(next);
      for (const item of draftItemsOf(thread)) {
        if (item.kind !== 'code' || !item.anchor) continue;
        const text = next.get(item.filePath);
        if (text !== undefined) useDraftContent.getState().locate(thread, item.id, locateNote(item.anchor, text));
      }
    });
    return () => {
      stale = true;
    };
  }, [open, paths, files, readTexts, thread]);

  return {
    notes: written.map((note) =>
      note.anchor
        ? locate(note, texts)
        : { ...note, location: { state: 'here', startLine: note.startLine, endLine: note.endLine } },
    ),
  };
}
