'use client';

import { useRef, useState } from 'react';
import { XIcon } from 'lucide-react';
import { mfToast } from '@/lib/toast';
import { captureLabels } from '@/features/run/format-captures';
import { watchPlace } from '@/features/sessions/new-thread/draft-place';
import { useActiveThreadId } from '../../runtime/use-active-thread-id';
import {
  useDraftContent,
  useDraftItems,
  type DraftCapture,
  type DraftCodeNote,
  type DraftItem,
} from './draft-content-store';
import { DraftTile, ExtensionLead, ThumbLead, RemoveTileButton } from './DraftTile';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';
import { Button, RowActions } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import { cn } from '@/lib/utils';
import { AttachmentTrigger } from '@/components/ui/attachment';
import { NoteInput, NoteTile, type NoteActions } from './NoteTile';

function captureDetail(capture: DraftCapture, label: string): string {
  if (capture.selector) return `${label} · ${capture.selector}`;
  if (capture.region) return `${label} · Region ${Math.round(capture.region.w)}×${Math.round(capture.region.h)}`;
  return label;
}

function CaptureTile({
  capture,
  label,
  ...actions
}: { capture: DraftCapture; label: string } & Omit<NoteActions, 'note'>) {
  const detail = captureDetail(capture, label);
  return (
    <NoteTile
      testId="composer-capture-tile"
      preview={<img src={capture.imageDataUrl} alt={detail} className="max-h-52 object-contain" />}
      lead={<ThumbLead src={capture.imageDataUrl} />}
      subject={label}
      detail={detail}
      where={detail}
      note={capture.note}
      {...actions}
    />
  );
}

function CodeTile({ annotation, ...actions }: { annotation: DraftCodeNote } & Omit<NoteActions, 'note'>) {
  const { filePath, startLine, endLine, note } = annotation;
  const file = filePath.split(/[\\/]/).pop() ?? filePath;
  const lines = startLine === endLine ? `${startLine}` : `${startLine}–${endLine}`;
  return (
    <NoteTile
      testId="composer-code-tile"
      preview={<CodeLines item={annotation} />}
      excerpt={annotation.lineContent}
      lead={<ExtensionLead name={file} />}
      subject={`${file}:${lines}`}
      detail={`${file}:${lines}`}
      where={`${filePath}:${lines}`}
      note={note}
      {...actions}
    />
  );
}

function CodeLines({ item }: { item: DraftCodeNote }) {
  return (
    <pre aria-label="Selected lines" className="max-h-32 overflow-auto text-xs">
      {item.lineContent.split('\n').map((line, i) => (
        <div key={i}>
          <span className="mr-2 text-muted-foreground">{item.startLine + i}</span>
          {line}
        </div>
      ))}
    </pre>
  );
}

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

function GroupNote({ item, threadId }: { item: DraftCodeNote; threadId: string }) {
  const [open, setOpen] = useState(false);
  const row = useRef<HTMLButtonElement>(null);
  const lines = item.startLine === item.endLine ? `${item.startLine}` : `${item.startLine}–${item.endLine}`;
  const close = () => {
    setOpen(false);
    row.current?.focus();
  };
  return (
    <div>
      <div className="group flex min-h-7 items-center gap-1 rounded-sm pr-0.5 hover:bg-sidebar-accent">
        <button
          type="button"
          ref={row}
          data-testid={`composer-note-${item.id}`}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="flex min-w-0 flex-1 items-baseline gap-3 rounded-sm px-2 py-1 text-left text-body focus-visible:focus-line-inset"
        >
          <span className="w-12 shrink-0 font-mono text-meta text-muted-foreground">{lines}</span>
          <FadeLabel className={cn(!item.note.trim() && 'text-accent-ink')}>
            {item.note.replace(/\s+/g, ' ').trim() || 'Add a note'}
          </FadeLabel>
        </button>
        <RowActions>
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            data-testid={`composer-note-remove-${item.id}`}
            aria-label={`Remove note on line ${item.startLine}`}
            onClick={() => useDraftContent.getState().remove(threadId, item.id)}
          >
            <XIcon />
          </Button>
        </RowActions>
      </div>
      {open && (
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

function FileNotes({ items, threadId }: { items: DraftCodeNote[]; threadId: string }) {
  const path = items[0]!.filePath;
  const name = path.split(/[\\/]/).pop() ?? path;
  const empty = items.filter((item) => !item.note.trim()).length;
  const count = `${items.length} notes${empty ? `, ${empty} empty` : ''}`;
  return (
    <Popover>
      <DraftTile
        testId="composer-file-notes"
        lead={<ExtensionLead name={name} />}
        title={name}
        detail={count}
        full={path}
        remove={
          <RemoveTileButton
            data-testid={`composer-notes-remove-${items[0]!.id}`}
            label={`Remove ${items.length} notes on ${name}`}
            onClick={() => removeGroup(threadId, items, name)}
          />
        }
      >
        <PopoverTrigger asChild>
          <AttachmentTrigger
            data-testid="composer-code-tile"
            aria-label={`${path}, ${count}`}
            className="rounded-md focus-visible:focus-line-inset"
          />
        </PopoverTrigger>
      </DraftTile>
      <PopoverContent side="top" className="max-h-[45vh] w-80 gap-0 overflow-auto p-1.5">
        <div className="px-2 py-1 font-mono text-meta text-muted-foreground wrap-anywhere">{path}</div>
        {items.map((item) => (
          <GroupNote key={item.id} item={item} threadId={threadId} />
        ))}
      </PopoverContent>
    </Popover>
  );
}

function groupNotes(items: readonly DraftItem[]) {
  const captures = items.filter((item): item is DraftCapture => item.kind === 'capture');
  const labels = new Map(captureLabels(captures).map((label, index) => [captures[index]!.id, label]));
  const groups = new Map<string, DraftCodeNote[]>();
  for (const item of items)
    if (item.kind === 'code' && !item.selection) {
      const group = groups.get(item.filePath) ?? [];
      group.push(item);
      groups.set(item.filePath, group);
    }
  return { labels, groups };
}

export function DraftContentTiles({
  editing,
  setEditing,
}: {
  editing: string | undefined;
  setEditing: (id?: string) => void;
}) {
  const threadId = useActiveThreadId();
  const items = useDraftItems(threadId);
  const setNote = useDraftContent((s) => s.setNote);
  const remove = useDraftContent((s) => s.remove);
  if (threadId == null) return null;

  const { labels, groups } = groupNotes(items);
  return items.map((item) => {
    if (item.kind === 'code' && !item.selection) {
      const group = groups.get(item.filePath)!;
      if (group[0] !== item) return null;
      if (group.length > 1)
        return (
          <FileNotes
            key={item.filePath}
            threadId={threadId}
            items={[...group].sort((a, b) => a.startLine - b.startLine)}
          />
        );
    }
    const actions = {
      selection: item.selection,
      editing: editing === item.id,
      setEditing: (open: boolean) => setEditing(open ? item.id : undefined),
      setNote: (note: string) => setNote(threadId, item.id, note),
      remove: () => remove(threadId, item.id),
    };
    return item.kind === 'capture' ? (
      <CaptureTile key={item.id} capture={item} label={labels.get(item.id)!} {...actions} />
    ) : (
      <CodeTile key={item.id} annotation={item} {...actions} />
    );
  });
}
