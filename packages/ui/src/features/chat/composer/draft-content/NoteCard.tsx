'use client';

/** A card with a note: what it is, then the note. A press opens the whole of it over the note's field. */
import { useRef, type ReactNode } from 'react';
import { AttachmentTrigger } from '@/components/ui/attachment';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';
import { Textarea } from '@/components/ui/textarea';
import { DraftTile } from './DraftTile';

/** Which card's note is open, held by the strip so that a new one can open at once. */
export interface NoteOpen {
  editing: boolean;
  setEditing: (open: boolean) => void;
}

export const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

export function NoteInput({
  subject,
  note,
  setNote,
  close,
}: {
  subject: string;
  note: string;
  setNote: (value: string) => void;
  close: (escape: boolean) => void;
}) {
  return (
    <Textarea
      autoFocus
      data-testid="composer-note-input"
      aria-label={`Note on ${subject}`}
      placeholder="Add a note…"
      rows={2}
      value={note}
      onChange={(event) => setNote(event.target.value)}
      onKeyDown={(event) => {
        const composing = event.nativeEvent.isComposing || event.keyCode === 229;
        if (composing || event.shiftKey || !['Enter', 'Escape'].includes(event.key)) return;
        event.preventDefault();
        event.stopPropagation();
        close(event.key === 'Escape');
      }}
      className="min-h-16 max-h-32 resize-none text-body"
    />
  );
}

/** The popover over a card. Closed with Enter, the keyboard goes on to the message; otherwise back to the card. */
export function CardPopover({
  editing,
  setEditing,
  card,
  children,
}: NoteOpen & { card: ReactNode; children: (close: (escape: boolean) => void) => ReactNode }) {
  const anchor = useRef<HTMLSpanElement>(null);
  const toMessage = useRef(false);
  const close = (escape: boolean) => {
    toMessage.current = !escape;
    setEditing(false);
  };
  return (
    <Popover open={editing} onOpenChange={setEditing}>
      <span ref={anchor} className="contents">
        {card}
      </span>
      <PopoverContent
        align="start"
        side="top"
        className="max-h-(--radix-popover-content-available-height) w-88 max-w-[calc(100vw-1rem)] gap-2 overflow-y-auto p-2"
        onCloseAutoFocus={(event) => {
          if (!toMessage.current) return;
          toMessage.current = false;
          event.preventDefault();
          anchor.current
            ?.closest('[data-testid="chat-composer"]')
            ?.querySelector<HTMLElement>('[data-testid="chat-composer-input"]')
            ?.focus();
        }}
      >
        {children(close)}
      </PopoverContent>
    </Popover>
  );
}

export function CardTrigger({ label, ...props }: { label: string } & React.ComponentProps<typeof AttachmentTrigger>) {
  return (
    <PopoverTrigger asChild>
      <AttachmentTrigger
        type="button"
        aria-label={label}
        className="rounded-[9px] focus-visible:focus-line-inset"
        {...props}
      />
    </PopoverTrigger>
  );
}

export interface NoteCardProps extends NoteOpen {
  testId: string;
  lead: ReactNode;
  title: string;
  /** Size, path and source, for the tooltip. */
  where?: string;
  /** Names it to a screen reader where the title alone would not. */
  subject?: string;
  /** In place of the note while the content is not ready. */
  status?: { state: 'processing' | 'error'; text: string };
  /** What the person should know of it, in place of the invitation to add a note. */
  remark?: string;
  note: string;
  setNote: (value: string) => void;
  preview: ReactNode;
  remove: ReactNode;
}

export function NoteCard(props: NoteCardProps) {
  const { testId, lead, title, where, subject = title, status, remark, note, setNote, preview, remove } = props;
  const shown = oneLine(note);
  return (
    <CardPopover
      editing={props.editing && !status}
      setEditing={props.setEditing}
      card={
        <DraftTile
          testId={testId}
          lead={lead}
          title={title}
          state={status?.state}
          detail={status?.text ?? (shown || remark || 'Add a note')}
          invites={!status && !shown && !remark}
          full={[where ?? title, note.trim()].filter(Boolean).join(' · ')}
          remove={remove}
        >
          {!status && (
            <CardTrigger
              data-testid={shown ? 'composer-note-edit' : 'composer-note-add'}
              label={shown ? `Edit the note on ${subject}` : `Add a note on ${subject}`}
            />
          )}
        </DraftTile>
      }
    >
      {(close) => (
        <>
          {preview}
          <NoteInput subject={subject} note={note} setNote={setNote} close={close} />
        </>
      )}
    </CardPopover>
  );
}
