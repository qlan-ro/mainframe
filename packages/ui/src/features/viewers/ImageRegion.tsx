import { useRef, useState } from 'react';
import { useActiveThreadId } from '@/features/chat/runtime/use-active-thread-id';
import { draftGeneration } from '@/features/sessions/new-thread/draft-generation';
import { useAddToDraft } from '@/features/chat/composer/draft-content/use-add-to-draft';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import type { PointMode } from '@/features/workspace-tab/use-pointing';
import { mfToast } from '@/lib/toast';

type Point = { x: number; y: number };
function rect(a: Point, b: Point) {
  return { left: Math.min(a.x, b.x), top: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) };
}

function crop(image: HTMLImageElement, area: ReturnType<typeof rect>) {
  const canvas = document.createElement('canvas');
  const sx = image.naturalWidth / image.clientWidth,
    sy = image.naturalHeight / image.clientHeight;
  canvas.width = Math.round(area.width * sx);
  canvas.height = Math.round(area.height * sy);
  const context = canvas.getContext('2d');
  if (!context || !canvas.width || !canvas.height) throw new Error();
  context.drawImage(
    image,
    area.left * sx,
    area.top * sy,
    canvas.width,
    canvas.height,
    0,
    0,
    canvas.width,
    canvas.height,
  );
  const imageDataUrl = canvas.toDataURL();
  if (!imageDataUrl.startsWith('data:image/')) throw new Error();
  return {
    kind: 'capture' as const,
    type: 'screenshot' as const,
    imageDataUrl,
    region: { w: canvas.width, h: canvas.height },
  };
}

const destination = (thread?: string) => ({ thread, generation: draftGeneration(thread ?? '') });
type Destination = ReturnType<typeof destination>;
/** `take` gets the part at once. Without it, the part waits for its note. */
function useSelection(take?: (image: ReturnType<typeof crop>) => void) {
  const thread = useActiveThreadId();
  const [area, setArea] = useState<ReturnType<typeof rect>>();
  const [selected, setSelected] = useState<{ target: Destination; image: ReturnType<typeof crop> }>();

  function point(e: React.PointerEvent<HTMLButtonElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(box.width, e.clientX - box.left)),
      y: Math.max(0, Math.min(box.height, e.clientY - box.top)),
    };
  }
  function pick(button: HTMLButtonElement, target: Destination, selection?: ReturnType<typeof rect>) {
    const img = button.parentElement?.querySelector('img');
    if (!img) return;
    try {
      const image = crop(img, selection ?? { left: 0, top: 0, width: img.clientWidth, height: img.clientHeight });
      if (take) take(image);
      else setSelected({ target, image });
    } catch {
      mfToast.error('Couldn’t copy this region', { description: 'Try a smaller selection.' });
    }
  }
  return { thread, area, setArea, selected, point, pick };
}

/** Comment: a press takes the whole picture, a drag a part, and a note goes with it. Capture: a drag adds the part at once. */
export function ImageRegion({ mode, close }: { mode: PointMode; close: () => void }) {
  const start = useRef<(Point & Destination) | null>(null);
  const add = useAddToDraft();
  const [note, setNote] = useState('');
  const { thread, area, setArea, selected, point, pick } = useSelection(
    mode === 'capture' ? (image) => add([{ ...image, note: '' }]) && close() : undefined,
  );
  function attach() {
    if (!selected) return;
    const { target } = selected;
    if (thread !== target.thread || target.generation !== draftGeneration(thread ?? '')) {
      mfToast.warning('This picture belongs to another session or folder', {
        description: 'Copy your note, then select the picture again.',
      });
      return;
    }
    if (add([{ ...selected.image, note }])) close();
  }
  return (
    <>
      <button
        type="button"
        ref={(el) => {
          if (!selected) el?.focus();
        }}
        aria-label="Drag to select a region or press Enter for the whole picture"
        data-testid="image-select"
        className="absolute inset-0 cursor-crosshair touch-none focus-visible:focus-line-inset"
        onKeyDown={(e) => {
          if (e.key === 'Escape') close();
          if (e.key === 'Enter') pick(e.currentTarget, destination(thread));
        }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          start.current = { ...point(e), ...destination(thread) };
        }}
        onPointerMove={(e) => {
          if (start.current) setArea(rect(start.current, point(e)));
        }}
        onPointerCancel={() => {
          start.current = null;
          setArea(undefined);
        }}
        onPointerUp={(e) => {
          if (!start.current) return;
          const target = start.current;
          const box = rect(target, point(e));
          start.current = null;
          if (box.width > 4 && box.height > 4) pick(e.currentTarget, target, box);
          else if (mode === 'comment') pick(e.currentTarget, target);
        }}
      >
        {area && <span className="absolute border border-primary bg-primary/10" style={area} />}
      </button>
      {selected && imageNote(note, setNote, close, attach)}
    </>
  );
}

function imageNote(note: string, setNote: (value: string) => void, close: () => void, attach: () => void) {
  return (
    <div className="fixed bottom-12 right-6 z-50 flex w-64 flex-col gap-2 rounded-md border border-border bg-card p-2 shadow-md">
      <span className="text-xs font-medium">Comment</span>
      <Textarea
        autoFocus
        data-testid="image-note"
        aria-label="Picture note"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') close();
        }}
      />
      <div className="flex justify-end gap-1">
        <Button size="xs" variant="outline" data-testid="image-cancel" onClick={close}>
          Cancel
        </Button>
        <Button size="xs" data-testid="image-add" onClick={attach}>
          Add to message
        </Button>
      </div>
    </div>
  );
}
