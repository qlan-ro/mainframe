import { Button } from '@/components/ui/button';
import { MessageSquare, X } from 'lucide-react';
import { FadeLabel } from '@/components/ui/fade-label';
import { useLineQuestions } from '../line-questions/line-questions-store';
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
  const asked = useLineQuestions(id).slice(-1)[0];
  const blankQuestion = !text.trim() && asked;
  return (
    <div data-testid={`editor-note-row-${id}`} className="px-3.5 py-0.5 font-sans">
      <div className="group flex items-center gap-1 rounded-md bg-muted px-0.5">
        <Button
          variant="ghost"
          size="xs"
          data-testid={`editor-note-${id}`}
          className="min-w-0 flex-1 justify-start font-normal"
          onClick={onOpen}
        >
          <MessageSquare className="text-primary" aria-hidden />
          <FadeLabel>{text || asked?.text || 'Continue comment'}</FadeLabel>
        </Button>
        {unsent && (
          <>
            <span className="shrink-0 text-xs text-muted-foreground">
              {blankQuestion ? 'Asked' : UNSENT[unsent]}
            </span>
            {text.trim() && (
              <Button variant="ghost" size="xs" data-testid={`editor-note-add-${id}`} onClick={onAdd}>
                Add
              </Button>
            )}
          </>
        )}
        <Button
          variant="ghost"
          size="icon-xs"
          data-testid={`editor-note-remove-${id}`}
          aria-label="Remove comment"
          className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
          onClick={onRemove}
        >
          <X />
        </Button>
      </div>
    </div>
  );
}
