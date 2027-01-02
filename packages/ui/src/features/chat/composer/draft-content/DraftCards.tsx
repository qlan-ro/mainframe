'use client';

/** The cards of what a draft carries besides its files. Comments in one file share a card. */
import { useRef } from 'react';
import { XIcon } from 'lucide-react';
import { Button, RowActions } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import { captureLabels } from '@/features/run/format-captures';
import { watchPlace } from '@/features/sessions/new-thread/draft-place';
import { mfToast } from '@/lib/toast';
import { onFirstClick } from '@/lib/first-click';
import { cn } from '@/lib/utils';
import { CodeLines, lineRange } from './CodeLines';
import {
  useDraftContent,
  useDraftItems,
  type DraftCapture,
  type DraftCodeNote,
  type DraftItem,
} from './draft-content-store';
import { DraftTile, ExtensionLead, RemoveTileButton } from './DraftTile';
import { CaptureCard, CodeCard, LeftNoteCard, QuoteCard, SelectedQuote } from './ItemCards';
import { CardPopover, CardTrigger, NoteInput, oneLine, type NoteOpen } from './NoteCard';

function removeGroup(threadId: string, items: DraftCodeNote[], name: string) {
  const current = watchPlace(threadId);
  const undo = useDraftContent.getState().removeGroup(
    threadId,
    items.map((item) => item.id),
  );
  mfToast.info(`Removed ${items.length} notes on ${name}`, {
    action: {
      label: 'Undo',
      onClick: () => {
        if (current() && undo()) return;
        mfToast.info('Nothing to undo', { description: 'That draft was sent, closed or moved.' });
      },
    },
  });
}

function GroupNote({
  item,
  threadId,
  editing,
  setEditing,
  done,
}: { item: DraftCodeNote; threadId: string; done: () => void } & NoteOpen) {
  const row = useRef<HTMLButtonElement>(null);
  const lines = lineRange(item);
  const close = (escape: boolean) => {
    if (!escape) return done();
    setEditing(false);
    row.current?.focus();
  };
  return (
    <div>
      <div className="group flex min-h-7 items-center gap-1 rounded-sm pr-0.5 hover:bg-sidebar-accent">
        <button
          type="button"
          ref={row}
          data-testid={`composer-note-${item.id}`}
          aria-expanded={editing}
          onClick={() => setEditing(!editing)}
          className="flex min-w-0 flex-1 items-baseline gap-3 rounded-sm px-2 py-1 text-left text-body focus-visible:focus-line-inset"
        >
          <span className="w-12 shrink-0 font-mono text-meta text-muted-foreground">{lines}</span>
          <FadeLabel className={cn(!item.note.trim() && 'text-accent-ink')}>
            {oneLine(item.note) || 'Add a note'}
          </FadeLabel>
        </button>
        <RowActions>
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            data-testid={`composer-note-remove-${item.id}`}
            aria-label={`Remove note on line ${item.startLine}`}
            onClick={onFirstClick(() => useDraftContent.getState().remove(threadId, item.id))}
          >
            <XIcon />
          </Button>
        </RowActions>
      </div>
      {editing && (
        <div className="space-y-1 px-2 pt-1 pb-2">
          <CodeLines item={item} />
          <NoteInput
            subject={`line ${lines}`}
            note={item.note}
            setNote={(note) => useDraftContent.getState().setNote(threadId, item.id, note)}
            close={close}
          />
        </div>
      )}
    </div>
  );
}

interface Editing {
  threadId: string;
  editing: string | undefined;
  setEditing: (id?: string) => void;
}

function FileNotes({ items, threadId, editing, setEditing }: { items: DraftCodeNote[] } & Editing) {
  const path = items[0]!.filePath;
  const name = path.split(/[\\/]/).pop() ?? path;
  const count = `See ${items.length} notes`;
  const card = (
    <DraftTile
      testId="composer-file-notes"
      lead={<ExtensionLead name={name} />}
      title={name}
      detail={count}
      invites
      full={path}
      remove={
        <RemoveTileButton
          data-testid={`composer-notes-remove-${items[0]!.id}`}
          label={`Remove ${items.length} notes on ${name}`}
          onClick={() => removeGroup(threadId, items, name)}
        />
      }
    >
      <CardTrigger data-testid="composer-code-tile" label={`${path}, ${count}`} />
    </DraftTile>
  );
  // `editing` is the list itself, by its path, or one of its rows.
  return (
    <CardPopover
      editing={editing === path || items.some((item) => item.id === editing)}
      setEditing={(open) => setEditing(open ? path : undefined)}
      card={card}
    >
      {(close) => (
        <div>
          <div className="px-2 py-1 font-mono text-meta text-muted-foreground wrap-anywhere">{path}</div>
          {items.map((item) => (
            <GroupNote
              key={item.id}
              item={item}
              threadId={threadId}
              editing={editing === item.id}
              setEditing={(open) => setEditing(open ? item.id : path)}
              done={() => close(false)}
            />
          ))}
        </div>
      )}
    </CardPopover>
  );
}

function groupNotes(items: readonly DraftItem[]) {
  const captures = items.filter((item): item is DraftCapture => item.kind === 'capture');
  const labels = new Map(captureLabels(captures).map((label, index) => [captures[index]!.id, label]));
  const groups = new Map<string, DraftCodeNote[]>();
  for (const item of items)
    if (item.kind === 'code') groups.set(item.filePath, [...(groups.get(item.filePath) ?? []), item]);
  return { labels, groups };
}

/** `present`: ids of the cards that show their note themselves. */
export function DraftCards({ present, ...props }: { present: readonly (string | undefined)[] } & Editing) {
  const { threadId, editing, setEditing } = props;
  const items = useDraftItems(threadId);
  const { labels, groups } = groupNotes(items);
  return items.map((item) => {
    const open = {
      threadId,
      editing: editing === item.id,
      setEditing: (next: boolean) => setEditing(next ? item.id : undefined),
    };
    if (item.kind === 'capture')
      return <CaptureCard key={item.id} item={item} label={labels.get(item.id)!} {...open} />;
    if (item.kind === 'quote' && item.app !== undefined)
      return <SelectedQuote key={item.id} item={item} threadId={threadId} />;
    if (item.kind === 'quote') return <QuoteCard key={item.id} item={item} {...open} />;
    if (item.kind === 'note')
      return present.includes(item.id) ? null : <LeftNoteCard key={item.id} item={item} {...open} />;
    const group = groups.get(item.filePath)!;
    if (group.length === 1) return <CodeCard key={item.id} item={item} {...open} />;
    if (group[0] !== item) return null;
    return <FileNotes key={item.filePath} {...props} items={[...group].sort((a, b) => a.startLine - b.startLine)} />;
  });
}
