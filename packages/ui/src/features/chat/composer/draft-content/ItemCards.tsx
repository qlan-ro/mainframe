/** One card each for a capture, a quote, commented code, and a note that lost its file. */
import type { ReactNode } from 'react';
import { ListChecks, QuoteIcon } from 'lucide-react';
import { findMainChat } from '@/features/side-chat/main-chat-quote';
import { plainReply } from '../../messages/plain-reply';
import { CodeLines, lineRange } from './CodeLines';
import {
  useDraftContent,
  type DraftCapture,
  type DraftCodeNote,
  type DraftItem,
  type DraftNote,
  type DraftQuote,
} from './draft-content-store';
import { regionPlace } from './PickedNote';
import { ExtensionLead, IconLead, RemoveTileButton, ThumbLead } from './DraftTile';
import { NoteCard, oneLine, type NoteCardProps, type NoteOpen } from './NoteCard';

type CardOf<T> = { item: T; threadId: string } & NoteOpen;
type Shown = Pick<NoteCardProps, 'testId' | 'lead' | 'title' | 'where' | 'remark' | 'preview'> & { subject: string };

function ItemCard({ item, threadId, editing, setEditing, ...shown }: CardOf<DraftItem> & Shown) {
  const { setNote, remove } = useDraftContent.getState();
  return (
    <NoteCard
      {...shown}
      editing={editing}
      setEditing={setEditing}
      note={item.note}
      setNote={(note) => setNote(threadId, item.id, note)}
      remove={
        <RemoveTileButton
          data-testid="composer-draft-item-remove"
          label={`Remove ${shown.subject}`}
          onClick={() => remove(threadId, item.id)}
        />
      }
    />
  );
}

const Small = ({ children }: { children: ReactNode }) => (
  <p className="px-1 text-meta text-muted-foreground wrap-anywhere">{children}</p>
);

export function CaptureCard({ label, ...card }: { label: string } & CardOf<DraftCapture>) {
  const { imageDataUrl, selector, region } = card.item;
  const place = selector ?? (region ? regionPlace(region) : 'Whole page');
  const where = `${label} · ${place}`;
  return (
    <ItemCard
      {...card}
      testId="composer-capture-tile"
      lead={<ThumbLead src={imageDataUrl} />}
      title={place}
      subject={label}
      where={where}
      preview={
        <>
          <img src={imageDataUrl} alt={where} className="max-h-52 max-w-full rounded-md object-contain" />
          <Small>{where}</Small>
        </>
      }
    />
  );
}

export function CodeCard(card: CardOf<DraftCodeNote>) {
  const { filePath } = card.item;
  const file = filePath.split(/[\\/]/).pop() ?? filePath;
  const title = `${file}:${lineRange(card.item)}`;
  return (
    <ItemCard
      {...card}
      testId="composer-code-tile"
      lead={<ExtensionLead name={file} />}
      title={title}
      subject={title}
      where={`${filePath}:${lineRange(card.item)}`}
      preview={<CodeLines item={card.item} />}
    />
  );
}

export function QuoteCard(card: CardOf<DraftQuote>) {
  const { quote, source, markdown, from } = card.item;
  const shown = (markdown && plainReply(quote)) || quote;
  const main = findMainChat(quote)?.title;
  const title = main ?? `“${oneLine(shown).slice(0, 200)}”`;
  return (
    <ItemCard
      {...card}
      testId="composer-quote-card"
      lead={
        <IconLead>
          <QuoteIcon />
        </IconLead>
      }
      title={title}
      subject={main ?? 'this quote'}
      remark={from && `From “${from.title}”`}
      where={[title, source].filter(Boolean).join(' · ')}
      preview={
        <div className="space-y-1 rounded-md bg-muted px-3 py-2">
          <div
            data-testid="composer-quote-text"
            className="max-h-[30vh] overflow-y-auto text-body wrap-anywhere whitespace-pre-wrap"
          >
            {shown}
          </div>
          {source && <div className="text-meta text-muted-foreground">{source}</div>}
        </div>
      }
    />
  );
}

/** Text selected in another app: it is what the message is about, so it stands there in full. */
export function SelectedQuote({ item: { id, quote, app }, threadId }: Pick<CardOf<DraftQuote>, 'item' | 'threadId'>) {
  return (
    <blockquote
      data-testid="composer-selected-text"
      className="group/tile relative w-full min-w-0 border-s-2 border-input ps-2.5 pe-8 text-muted-foreground"
    >
      <p tabIndex={0} className="max-h-24 overflow-y-auto text-body wrap-anywhere whitespace-pre-wrap">
        {quote}
      </p>
      {app && <footer className="text-meta">From {app}</footer>}
      <RemoveTileButton
        data-testid="composer-draft-item-remove"
        label="Remove this quote"
        onClick={() => useDraftContent.getState().remove(threadId, id)}
      />
    </blockquote>
  );
}

/** A note whose file or task is not here: a restart lost it, or it stayed on another worker. */
export function LeftNoteCard(card: CardOf<DraftNote>) {
  const { name, on } = card.item;
  const missing = `Not attached any more.${on === 'file' ? ' Add the file again to join it to this note.' : ''}`;
  return (
    <ItemCard
      {...card}
      testId="composer-left-note"
      lead={
        on === 'task' ? (
          <IconLead>
            <ListChecks />
          </IconLead>
        ) : (
          <ExtensionLead name={name} />
        )
      }
      title={name}
      subject={name}
      where={`${name} · ${missing}`}
      preview={<Small>{missing}</Small>}
    />
  );
}
