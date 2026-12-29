'use client';

import { FadeLabel } from '@/components/ui/fade-label';
import { cn } from '@/lib/utils';
import { useEffect, useRef, useState, type ReactNode, type Ref } from 'react';
import { AttachmentTrigger } from '@/components/ui/attachment';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';
import { Textarea } from '@/components/ui/textarea';
import { DraftTile, RemoveTileButton } from './DraftTile';

export interface NoteActions {
  note: string;
  setNote: (value: string) => void;
  remove: () => void;
  editing: boolean;
  setEditing: (open: boolean) => void;
  selection?: boolean;
}

/** The same words, whether being written or folded, as the message under them. */
const WRITTEN = 'text-composer-input';
const BARE_FIELD =
  'min-h-0 rounded-none border-0 bg-transparent p-0 shadow-none focus-visible:border-0 focus-visible:shadow-none focus-visible:outline-none dark:bg-transparent';

interface NoteTileProps extends NoteActions {
  testId: string;
  lead: ReactNode;
  subject: string;
  detail: string;
  where: string;
  excerpt?: string;
  preview: ReactNode;
}

export function NoteInput({
  subject,
  note,
  setNote,
  close,
  placeholder = 'Add a note…',
  className,
}: {
  subject: string;
  note: string;
  setNote: (value: string) => void;
  close: (escape: boolean) => void;
  placeholder?: string;
  className?: string;
}) {
  return (
    <Textarea
      autoFocus
      data-testid="composer-note-input"
      aria-label={`Note on ${subject}`}
      placeholder={placeholder}
      rows={1}
      value={note}
      onChange={(event) => setNote(event.target.value)}
      onKeyDown={(event) => {
        if (
          event.nativeEvent.isComposing ||
          event.keyCode === 229 ||
          event.shiftKey ||
          !['Enter', 'Escape'].includes(event.key)
        )
          return;
        event.preventDefault();
        event.stopPropagation();
        close(event.key === 'Escape');
      }}
      className={cn('min-h-10 max-h-32 resize-none text-body', className)}
    />
  );
}

/** What was picked, on one line: for code its first line, and where it is from. */
function SelectionLine({
  control,
  subject,
  detail,
  excerpt,
  lead,
  note,
  editing,
  setEditing,
}: NoteTileProps & { control: Ref<HTMLButtonElement> }) {
  const [first, ...rest] = (excerpt ?? '').split('\n').filter((line) => line.trim());
  return (
    <button
      type="button"
      ref={control}
      data-testid={note.trim() ? 'composer-note-edit' : 'composer-note-add'}
      aria-label={note.trim() ? `Edit the note on ${subject}` : `Add a note on ${subject}`}
      aria-expanded={editing}
      onClick={() => setEditing(!editing)}
      className="relative flex w-full min-w-0 items-center gap-3 py-0.5 pr-8 pl-3 text-left font-mono text-meta/[19px] text-muted-foreground before:absolute before:inset-y-[3px] before:left-0 before:w-0.5 before:rounded-full before:bg-hairline-strong hover:text-foreground focus-visible:focus-line-inset"
    >
      {first === undefined ? (
        lead
      ) : (
        <FadeLabel className="flex-1">{first.trim() + (rest.length ? ' …' : '')}</FadeLabel>
      )}
      <FadeLabel className={first === undefined ? undefined : 'max-w-1/2 shrink-0'}>{detail}</FadeLabel>
    </button>
  );
}

function SelectionRow(props: NoteTileProps) {
  const { testId, subject, excerpt, preview, note, editing, setEditing, remove } = props;
  const row = useRef<HTMLDivElement>(null);
  const control = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(editing);
  useEffect(() => {
    // Folding takes the focused field away. Enter has already moved on to the message.
    if (wasEditing.current && !editing && document.activeElement === document.body) control.current?.focus();
    wasEditing.current = editing;
  }, [editing]);
  const close = (escape: boolean) => {
    if (!escape)
      row.current
        ?.closest('[data-testid="chat-composer"]')
        ?.querySelector<HTMLElement>('[data-testid="chat-composer-input"]')
        ?.focus();
    setEditing(false);
  };
  return (
    <div ref={row} data-testid={testId} className="group/tile relative w-full min-w-0 space-y-1 px-1">
      {(!editing || excerpt === undefined) && <SelectionLine {...props} control={control} />}
      {editing && preview}
      <RemoveTileButton
        data-testid="composer-draft-item-remove"
        label={`Remove ${subject}`}
        onClick={remove}
        className={cn(
          'absolute right-1 opacity-0 group-hover/tile:opacity-100 group-focus-within/tile:opacity-100',
          editing && excerpt !== undefined ? 'top-2 right-2' : 'top-0',
        )}
      />
      {editing ? (
        <NoteInput {...props} close={close} placeholder="Add a message…" className={cn(BARE_FIELD, WRITTEN)} />
      ) : (
        <button
          type="button"
          data-testid="composer-selection-note"
          onClick={() => setEditing(true)}
          className={cn(
            'block w-full text-left whitespace-pre-wrap wrap-anywhere focus-visible:focus-line-inset data-empty:text-muted-foreground',
            WRITTEN,
          )}
          data-empty={!note.trim() || undefined}
        >
          {note.trim() ? note : 'Add a message…'}
        </button>
      )}
    </div>
  );
}

export function NoteTile(props: NoteTileProps) {
  const [open, setOpen] = useState(false);
  if (props.selection) return <SelectionRow {...props} />;
  const { testId, lead, subject, detail, where, note, remove, preview } = props;
  const shown = note.replace(/\s+/g, ' ').trim();
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <DraftTile
        testId={testId}
        lead={lead}
        title={shown || 'Add a note'}
        detail={detail}
        monoDetail
        full={[note.trim(), where].filter(Boolean).join(' · ')}
        remove={
          <RemoveTileButton data-testid="composer-draft-item-remove" label={`Remove ${subject}`} onClick={remove} />
        }
      >
        <PopoverTrigger asChild>
          <AttachmentTrigger
            type="button"
            data-testid={shown ? 'composer-note-edit' : 'composer-note-add'}
            aria-label={shown ? `Edit the note on ${subject}` : `Add a note on ${subject}`}
            className="rounded-md focus-visible:focus-line-inset"
          />
        </PopoverTrigger>
      </DraftTile>
      <PopoverContent align="start" side="top" className="w-80 space-y-2 p-2">
        {preview}
        <NoteInput {...props} close={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  );
}
