import { Button } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import type { FileNote } from './use-file-notes';

export const UNSENT = { comment: 'Not in your message', edit: 'Edit not in your message' };

interface NoteRowProps {
  note: FileNote;
  onOpen: () => void;
  onAdd: () => void;
  onRemove: () => void;
}

/** A closed comment under its line. */
export function NoteRow({ note: { id, text, unsent }, onOpen, onAdd, onRemove }: NoteRowProps) {
  return (
    <div data-testid={`editor-note-row-${id}`} className="group flex items-center gap-1 bg-muted px-2 font-sans">
      <Button
        variant="ghost"
        size="xs"
        data-testid={`editor-note-${id}`}
        className="min-w-0 flex-1 justify-start"
        onClick={onOpen}
      >
        <FadeLabel>{text || 'Continue comment'}</FadeLabel>
      </Button>
      {unsent && (
        <>
          <span className="shrink-0 text-xs text-muted-foreground">{UNSENT[unsent]}</span>
          {text.trim() && (
            <Button variant="ghost" size="xs" data-testid={`editor-note-add-${id}`} onClick={onAdd}>
              Add
            </Button>
          )}
        </>
      )}
      <Button
        variant="ghost"
        size="xs"
        data-testid={`editor-note-remove-${id}`}
        aria-label="Remove comment"
        className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
        onClick={onRemove}
      >
        ×
      </Button>
    </div>
  );
}
