'use client';

/** A draft's preview captures and code annotations, as tiles beside its files (C14). */
import { captureLabels } from '@/features/run/format-captures';
import { useActiveThreadId } from '../../runtime/use-active-thread-id';
import { useDraftContent, useDraftItems, type DraftCapture, type DraftCodeNote } from './draft-content-store';
import { ExtensionLead, ThumbLead } from './DraftTile';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { NoteTile } from './NoteTile';

interface TileActions {
  setNote: (note: string) => void;
  remove: () => void;
}

function captureDetail(capture: DraftCapture, label: string): string {
  if (capture.selector) return `${label} · ${capture.selector}`;
  if (capture.region) return `${label} · Region ${Math.round(capture.region.w)}×${Math.round(capture.region.h)}`;
  return label;
}

function CaptureTile({ capture, label, ...actions }: { capture: DraftCapture; label: string } & TileActions) {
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

function CodeTile({ annotation, ...actions }: { annotation: DraftCodeNote } & TileActions) {
  const { filePath, startLine, endLine, note } = annotation;
  const file = filePath.split(/[\\/]/).pop() ?? filePath;
  const lines = startLine === endLine ? `${startLine}` : `${startLine}–${endLine}`;
  return (
    <NoteTile
      testId="composer-code-tile"
      preview={<CodeLines item={annotation} />}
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
    <pre className="max-h-52 overflow-auto text-xs">
      {item.lineContent.split('\n').map((line, i) => (
        <div key={i}>
          <span className="mr-2 text-muted-foreground">{item.startLine + i}</span>
          {line}
        </div>
      ))}
    </pre>
  );
}

function FileNotes({ items, threadId }: { items: DraftCodeNote[]; threadId: string }) {
  const path = items[0]!.filePath;
  const name = path.split(/[\\/]/).pop();
  const empty = items.filter((item) => !item.note.trim()).length;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button type="button" variant="secondary" data-testid="composer-code-tile" title={path} className="max-w-full">
          <span className="truncate">{name}</span>
          {items.length} notes{empty ? ` · ${empty} empty` : ''}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="max-h-[45vh] overflow-auto">
        {items.map((item) => (
          <div key={item.id}>
            <div className="flex items-center justify-between">
              <span>
                {name}:{item.startLine}
              </span>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                data-testid={`composer-note-remove-${item.id}`}
                onClick={() => useDraftContent.getState().remove(threadId, item.id)}
              >
                Remove
              </Button>
            </div>
            <CodeLines item={item} />
            <Textarea
              data-testid={`composer-note-${item.id}`}
              aria-label={`Note on line ${item.startLine}`}
              value={item.note}
              onChange={(event) => useDraftContent.getState().setNote(threadId, item.id, event.target.value)}
            />
          </div>
        ))}
      </PopoverContent>
    </Popover>
  );
}

export function DraftContentTiles() {
  const threadId = useActiveThreadId();
  const items = useDraftItems(threadId);
  const setNote = useDraftContent((s) => s.setNote);
  const remove = useDraftContent((s) => s.remove);
  if (threadId == null) return null;

  const captures = items.filter((item): item is DraftCapture => item.kind === 'capture');
  const labels = new Map(captureLabels(captures).map((label, index) => [captures[index]!.id, label]));
  const groups = new Map<string, DraftCodeNote[]>();
  for (const item of items)
    if (item.kind === 'code') {
      const group = groups.get(item.filePath) ?? [];
      group.push(item);
      groups.set(item.filePath, group);
    }
  return items.map((item) => {
    if (item.kind === 'code') {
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
