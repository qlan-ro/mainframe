import { useMessageComments } from '../editor/inline-comments/message-notes';
import type { NoteLocation } from './locate-note';
import { usePlaceDraftNotes } from './use-place-draft-notes';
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

export type LocatedNote = ReviewNote & { location: NoteLocation };

interface ReviewNotesOptions {
  /** The changed files, a new list on every reload: the notes are checked again then. */
  files: readonly WorkingChangeFile[];
  open: boolean;
}

export function useReviewNotes({ files, open }: ReviewNotesOptions): readonly LocatedNote[] {
  const { comments } = useMessageComments();
  usePlaceDraftNotes(open, files);
  return comments.map(({ anchor, locationState = 'here', startLine, endLine, note, ...comment }) => ({
    id: comment.id,
    filePath: comment.filePath,
    lineContent: comment.lineContent,
    text: note,
    source: anchor?.source ?? '',
    startLine: anchor?.startLine ?? startLine,
    endLine: anchor?.endLine ?? endLine,
    location: { state: locationState, startLine, endLine },
  }));
}
