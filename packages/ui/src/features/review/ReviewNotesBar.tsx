/**
 * The bottom of Review: the notes that cannot be reached on their line, each
 * with the reason, then the bar that sends every note in one message.
 */
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { InlineCommentWidget } from '@/features/editor/inline-comments/InlineCommentWidget';
import { SubmitReviewBar } from '@/features/editor/inline-comments/SubmitReviewBar';
import { useReviewNotesStore } from './review-notes-store';
import type { LocatedNote, ReviewNotes } from './use-review-notes';
import type { WorkingChangeFile } from './use-working-changes';

function whyApart({ filePath, startLine, endLine, location }: LocatedNote, listed: ReadonlySet<string> | null) {
  const [lines, has, is] =
    startLine === endLine ? [`Line ${startLine}`, 'has', 'is'] : [`Lines ${startLine}–${endLine}`, 'have', 'are'];
  if (location.state === 'changed') return `${lines} ${has} changed since you wrote this comment.`;
  if (location.state === 'gone') return `${lines} ${is} gone.`;
  if (listed && !listed.has(filePath)) return 'This file is not among the changes shown.';
  return null;
}

function ApartNote({ session, note, reason }: { session: string; note: LocatedNote; reason: string }) {
  const [editing, setEditing] = useState(false);
  const { setText, remove } = useReviewNotesStore.getState();
  if (editing) {
    return (
      <InlineCommentWidget
        text={note.text}
        lineNumber={note.startLine}
        endLine={note.endLine}
        lineContent={note.lineContent}
        notice={reason}
        onTextChange={(text) => setText(session, note.id, text)}
        onSave={() => setEditing(false)}
        onClose={() => (note.text.trim() ? setEditing(false) : remove(session, note.id))}
        onDelete={() => remove(session, note.id)}
      />
    );
  }
  return (
    <div data-testid={`review-note-${note.id}`} className="flex items-start gap-2 px-3 py-1.5 text-xs">
      <div className="min-w-0 flex-1">
        <p className="text-muted-foreground">
          <span className="font-mono break-all text-foreground">{note.filePath}</span> · {reason}
        </p>
        <p className="line-clamp-2 break-words text-foreground">{note.text}</p>
      </div>
      <Button size="xs" variant="ghost" data-testid={`review-note-edit-${note.id}`} onClick={() => setEditing(true)}>
        Edit
      </Button>
      <Button
        size="xs"
        variant="ghost"
        data-testid={`review-note-remove-${note.id}`}
        onClick={() => remove(session, note.id)}
      >
        Remove
      </Button>
    </div>
  );
}

interface ReviewNotesBarProps extends ReviewNotes {
  session: string;
  /** Null while the changed files are not known. */
  files: readonly WorkingChangeFile[] | null;
}

export function ReviewNotesBar({ session, files, notes, sending, send }: ReviewNotesBarProps) {
  if (notes.length === 0) {
    if (!files?.length) return null;
    return (
      <p
        data-testid="review-notes-hint"
        className="shrink-0 border-t border-border bg-card px-3 py-2 text-xs text-muted-foreground"
      >
        To comment on a line for the agent, point at it and click the button beside it, or put the cursor on it and
        press Enter.
      </p>
    );
  }
  const listed = files && new Set(files.map((file) => file.path));
  const apart = notes.flatMap((note) => {
    const reason = note.text.trim() ? whyApart(note, listed) : null;
    return reason ? [{ note, reason }] : [];
  });
  return (
    <div className="shrink-0">
      {apart.length > 0 && (
        <div data-testid="review-notes-apart" className="max-h-44 overflow-y-auto border-t border-border bg-card py-1">
          {apart.map(({ note, reason }) => (
            <ApartNote key={note.id} session={session} note={note} reason={reason} />
          ))}
        </div>
      )}
      <SubmitReviewBar
        placement="bottom"
        count={notes.length}
        filledCount={notes.filter((note) => note.text.trim()).length}
        fileCount={new Set(notes.map((note) => note.filePath)).size}
        sending={sending}
        onSubmit={() => void send()}
      />
    </div>
  );
}
