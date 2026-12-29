/**
 * The attachment grid and its upload button. All of the network and pending-file
 * bookkeeping lives in `use-task-attachments`; this is the tiles.
 */
import { FadeLabel } from '@/components/ui/fade-label';
import { useRef, useState } from 'react';
import { FileIcon, UploadIcon, XIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { AttachmentLightbox } from './AttachmentLightbox';
import { IMAGE_ACCEPT, useTaskAttachments, type AttachmentItem, type PendingAttachment } from './use-task-attachments';

interface TileProps {
  item: AttachmentItem;
  onZoom: (() => void) | null;
  onRemove?: () => void;
}

function AttachmentTile({ item, onZoom, onRemove }: TileProps) {
  const name = (
    <span className="absolute inset-x-0 bottom-0 bg-foreground/70 px-1 py-0.5 text-xs text-background">
      <FadeLabel>{item.filename}</FadeLabel>
    </span>
  );
  return (
    <div
      data-testid={`tasks-attach-${item.id}`}
      className="group/tile relative overflow-hidden rounded-md border border-border"
    >
      {onZoom != null && item.dataSrc != null ? (
        <button
          type="button"
          data-testid={`tasks-attach-zoom-${item.id}`}
          aria-label={`View ${item.filename}`}
          onClick={onZoom}
          className="block cursor-zoom-in focus-visible:focus-line-inset"
        >
          <img src={item.dataSrc} alt={item.filename} className="block size-20 object-cover" />
          {name}
        </button>
      ) : (
        <div className="flex size-20 items-center justify-center">
          <FileIcon className="size-5 text-muted-foreground" />
          {name}
        </div>
      )}
      {onRemove && (
        <Button
          type="button"
          data-testid={`tasks-attach-delete-${item.id}`}
          aria-label={`Remove ${item.filename}`}
          size="icon-xs"
          variant="secondary"
          onClick={onRemove}
          className="absolute top-0.5 right-0.5 opacity-0 transition-opacity group-hover/tile:opacity-100"
        >
          <XIcon />
        </Button>
      )}
    </div>
  );
}

interface TaskAttachmentsProps {
  port: number;
  todoId?: string;
  pending: PendingAttachment[];
  onPendingChange: (pending: PendingAttachment[]) => void;
  /** Surfaces the rejection reason next to the description field. */
  onRejectFile?: (reason: string) => void;
}

export function TaskAttachments({ port, todoId, pending, onPendingChange, onRejectFile }: TaskAttachmentsProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const { items, uploading, add, remove } = useTaskAttachments({
    port,
    todoId,
    pending,
    onPendingChange,
    onReject: onRejectFile,
  });

  return (
    <AttachmentGrid items={items} remove={remove}>
      <input
        ref={inputRef}
        type="file"
        accept={IMAGE_ACCEPT}
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void add(file);
          e.target.value = '';
        }}
      />
      <Button
        type="button"
        data-testid="tasks-attach-add"
        variant="outline"
        size="sm"
        busy={uploading}
        onClick={() => inputRef.current?.click()}
        className="w-full justify-start font-normal text-muted-foreground"
      >
        {!uploading && <UploadIcon />}
        Add image
      </Button>
    </AttachmentGrid>
  );
}

export function SavedAttachments({ port, todoId }: { port: number; todoId: string }) {
  const { items } = useTaskAttachments({ port, todoId, pending: [], onPendingChange: () => {} });
  return items.length ? <AttachmentGrid items={items} /> : null;
}

function AttachmentGrid({
  items,
  remove,
  children,
}: {
  items: AttachmentItem[];
  remove?: (item: AttachmentItem) => void;
  children?: React.ReactNode;
}) {
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  // The gallery is the image subset, so a tile has to map its own id to a slide.
  const gallery = items.filter((a) => a.mimeType.startsWith('image/') && a.dataSrc != null);
  const slideOf = new Map(gallery.map((a, i) => [a.id, i] as const));

  return (
    <div className="flex flex-col gap-1.5">
      <Label>Attachments</Label>

      {items.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {items.map((item) => {
            const slide = slideOf.get(item.id);
            return (
              <AttachmentTile
                key={item.id}
                item={item}
                onZoom={slide == null ? null : () => setLightboxIndex(slide)}
                onRemove={remove && (() => remove(item))}
              />
            );
          })}
        </div>
      )}

      <AttachmentLightbox
        images={gallery.map((a) => ({ src: a.dataSrc as string, alt: a.filename }))}
        index={lightboxIndex}
        onIndexChange={setLightboxIndex}
      />

      {children}
    </div>
  );
}
