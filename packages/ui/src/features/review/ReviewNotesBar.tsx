import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { InlineCommentWidget } from '@/features/editor/inline-comments/InlineCommentWidget';
import { UNSENT } from '@/features/editor/inline-comments/NoteRow';
import { useFileNotes, type FileNote } from '@/features/editor/inline-comments/use-file-notes';
import { MessageNotesBar, useMessageComments } from '../editor/inline-comments/message-notes';
import type { DraftCodeNote } from '../chat/composer/draft-content/draft-content-store';
import type { LocatedNote } from './use-review-notes';
import type { WorkingChangeFile } from './use-working-changes';

function whyApart({ filePath, startLine, endLine, location }: LocatedNote, listed: ReadonlySet<string> | null) {
  const [lines, has, is] =
    startLine === endLine ? [`Line ${startLine}`, 'has', 'is'] : [`Lines ${startLine}–${endLine}`, 'have', 'are'];
  if (location.state === 'changed') return `${lines} ${has} changed since you wrote this comment.`;
  if (location.state === 'gone') return `${lines} ${is} gone.`;
  if (listed && !listed.has(filePath)) return 'This file is not among the changes shown.';
  return null;
}

function ApartNote({ note, reason }: { note: LocatedNote; reason: string }) {
  const [editing, setEditing] = useState(false);
  const model = useFileNotes({ filePath: note.filePath, source: undefined });
  const { text, unsent }: Pick<FileNote, 'text' | 'unsent'> = model.notes.find(({ id }) => id === note.id) ?? note;
  if (editing) {
    return (
      <InlineCommentWidget
        text={text}
        lineNumber={note.startLine}
        endLine={note.endLine}
        lineContent={note.lineContent}
        notice={reason}
        onTextChange={(next) => model.setText(note.id, next)}
        onSave={() => void (model.addToMessage(note.id) && setEditing(false))}
        onClose={() => {
          model.closeNote(note.id);
          setEditing(false);
        }}
        onDelete={() => model.deleteNote(note.id)}
      />
    );
  }
  return (
    <div data-testid={`review-note-${note.id}`} className="flex items-start gap-2 px-3 py-1.5 text-xs">
      <div className="min-w-0 flex-1">
        <p className="text-muted-foreground">
          <span className="font-mono break-all text-foreground">{note.filePath}</span> · {reason}
        </p>
        <p className="line-clamp-2 break-words text-foreground">{text}</p>
        {unsent && <p className="text-muted-foreground">{UNSENT[unsent]}</p>}
      </div>
      <Button size="xs" variant="ghost" data-testid={`review-note-edit-${note.id}`} onClick={() => setEditing(true)}>
        Edit
      </Button>
      <Button
        size="xs"
        variant="ghost"
        data-testid={`review-note-remove-${note.id}`}
        onClick={() => model.deleteNote(note.id)}
      >
        Remove
      </Button>
    </div>
  );
}

interface ReviewNotesBarProps {
  notes: readonly LocatedNote[];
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
            <ApartNote key={note.id} note={note} reason={reason} />
          ))}
        </div>
      )}
      <MessageNotesBar onJump={onJump} />
    </div>
  );
}
