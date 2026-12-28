'use client';

import { FadeLabel } from '@/components/ui/fade-label';
import { useRef, useState, type ReactNode, type Ref } from 'react';
import { AttachmentTrigger } from '@/components/ui/attachment';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';
import { Textarea } from '@/components/ui/textarea';
import { ComposerHint } from '../composer-card-context';
import { DraftTile, RemoveTileButton } from './DraftTile';

export interface NoteActions {
  note: string;
  setNote: (value: string) => void;
  remove: () => void;
  editing: boolean;
  setEditing: (open: boolean) => void;
  selection?: boolean;
}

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
}: {
  subject: string;
  note: string;
  setNote: (value: string) => void;
  close: (escape: boolean) => void;
  placeholder?: string;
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
      className="min-h-10 max-h-32 resize-none text-body"
    />
  );
}

function SelectionHeader({
  control,
  subject,
  detail,
  where,
  excerpt,
  lead,
  note,
  editing,
  setEditing,
}: NoteTileProps & { control: Ref<HTMLButtonElement> }) {
  return (
    <ComposerHint
      label={
        <span className="block max-h-52 overflow-auto whitespace-pre-wrap wrap-anywhere">
          {where}
          {excerpt && '\n' + excerpt}
        </span>
      }
    >
      <button
        type="button"
        ref={control}
        data-testid={note.trim() ? 'composer-note-edit' : 'composer-note-add'}
        aria-label={note.trim() ? `Edit the note on ${subject}` : `Add a note on ${subject}`}
        aria-expanded={editing}
        onClick={() => setEditing(!editing)}
        className="flex w-full min-w-0 items-center gap-2 border-l-2 border-hairline-strong py-1 pr-8 pl-2 text-left font-mono text-meta text-muted-foreground hover:text-foreground focus-visible:focus-line-inset"
      >
        {!excerpt && lead}
        {excerpt && <FadeLabel className="flex-1">{excerpt}</FadeLabel>}
        <FadeLabel>{detail}</FadeLabel>
      </button>
    </ComposerHint>
  );
}

function SelectionRow(props: NoteTileProps) {
  const { testId, subject, excerpt, preview, note, editing, setEditing, remove } = props;
  const control = useRef<HTMLButtonElement>(null);
  const close = (escape: boolean) => {
    setEditing(false);
    if (escape) control.current?.focus();
    else
      control.current
        ?.closest('[data-testid="chat-composer"]')
        ?.querySelector<HTMLElement>('[data-testid="chat-composer-input"]')
        ?.focus();
  };
  return (
    <div data-testid={testId} className="group/tile relative w-full min-w-0">
      <SelectionHeader {...props} control={control} />
      <RemoveTileButton
        data-testid="composer-draft-item-remove"
        label={`Remove ${subject}`}
        onClick={remove}
        className="absolute top-0 right-1 opacity-0 group-hover/tile:opacity-100 group-focus-within/tile:opacity-100"
      />
      {editing ? (
        <div className="space-y-1">
          {(!excerpt || excerpt.includes('\n')) && preview}
          <NoteInput {...props} close={close} placeholder="Add a message…" />
        </div>
      ) : (
        <button
          type="button"
          data-testid="composer-selection-note"
          onClick={() => setEditing(true)}
          className="block w-full text-left text-body whitespace-pre-wrap wrap-anywhere focus-visible:focus-line-inset data-empty:text-muted-foreground"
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
