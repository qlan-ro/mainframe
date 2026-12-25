import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { InlineCommentWidget } from '@/features/editor/inline-comments/InlineCommentWidget';
import { MessageNotesBar, useMessageComments } from '../editor/inline-comments/message-notes';
import { useDraftContent, type DraftCodeNote } from '../chat/composer/draft-content/draft-content-store';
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
  const { setNote, remove } = useDraftContent.getState();
  const [text, setText] = useState(note.text);
  if (editing) {
    return (
      <InlineCommentWidget
        text={text}
        lineNumber={note.startLine}
        endLine={note.endLine}
        lineContent={note.lineContent}
        notice={reason}
        onTextChange={setText}
        onSave={() => {
          setNote(session, note.id, text);
          setEditing(false);
        }}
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
      <Button
        size="xs"
        variant="ghost"
        data-testid={`review-note-edit-${note.id}`}
        onClick={() => {
          setText(note.text);
          setEditing(true);
        }}
      >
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
  onJump: (note: DraftCodeNote) => void;
  /** Null while the changed files are not known. */
  files: readonly WorkingChangeFile[] | null;
}

export function ReviewNotesBar({ onJump, files, notes }: ReviewNotesBarProps) {
  const { thread: session } = useMessageComments();
  if (!session) return null;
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
      <MessageNotesBar onJump={onJump} />
    </div>
  );
}
