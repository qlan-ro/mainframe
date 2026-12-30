import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { isMacPlatform } from '@/features/shortcuts/platform';
import { cn } from '@/lib/utils';

export const ADD_KEYS = isMacPlatform() ? '⌘↩' : 'Ctrl+↩';

interface NoteBoxProps {
  /** `<testId>-input` and `<testId>-save`. */
  testId: string;
  /** What the note is about: "Lines 40–41", "#session-card", "Region 360 × 40". */
  place: string;
  note: string;
  setNote: (note: string) => void;
  add: () => void;
  close: () => void;
  /** Why it can't be added yet. */
  blocked?: string;
  placeholder?: string;
  /** Above the field. */
  children?: ReactNode;
  /** Before the Add button. */
  actions?: ReactNode;
  className?: string;
}

/** The one box for a note on what was picked in a workspace tab, right beside it. */
export function NoteBox({ testId, place, note, setNote, add, close, blocked, ...parts }: NoteBoxProps) {
  function key(event: React.KeyboardEvent) {
    const adds = event.key === 'Enter' && (event.metaKey || event.ctrlKey);
    if (event.nativeEvent.isComposing || (!adds && event.key !== 'Escape')) return;
    event.preventDefault();
    event.stopPropagation();
    if (!adds) close();
    else if (!blocked) add();
  }
  return (
    <div
      data-note-editor
      className={cn(
        'overflow-hidden rounded-lg border border-primary bg-card shadow-md has-[textarea:focus-visible]:focus-line-inset',
        parts.className,
      )}
    >
      {parts.children}
      <Textarea
        autoFocus
        data-testid={`${testId}-input`}
        aria-label={place ? `Note on ${place}` : 'Note'}
        value={note}
        onChange={(event) => setNote(event.target.value)}
        onKeyDown={key}
        placeholder={parts.placeholder ?? 'Add a note…'}
        className={cn(
          parts.placeholder ? 'min-h-14' : 'min-h-10',
          'max-h-40 resize-none rounded-none border-0 bg-transparent px-3 py-2 shadow-none focus-visible:border-0 focus-visible:outline-none',
        )}
      />
      <div className="flex flex-wrap items-center justify-end gap-1.5 border-t border-border py-1.5 pr-1.5 pl-3">
        <span className="mr-auto min-w-0 truncate text-meta text-muted-foreground">{place}</span>
        {parts.actions}
        <Button size="xs" data-testid={`${testId}-save`} onClick={add} disabledReason={blocked}>
          Add to message
          <span aria-hidden>{ADD_KEYS}</span>
        </Button>
      </div>
    </div>
  );
}
