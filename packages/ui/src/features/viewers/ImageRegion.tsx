import { useRef, useState } from 'react';
import { useAddToDraft } from '@/features/chat/composer/draft-content/use-add-to-draft';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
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
  return { imageDataUrl, region: { w: canvas.width, h: canvas.height } };
}

export function ImageRegion({ close }: { close: () => void }) {
  const add = useAddToDraft();
  const start = useRef<Point | null>(null);
  const [area, setArea] = useState<ReturnType<typeof rect>>();
  const [selected, setSelected] = useState<ReturnType<typeof crop>>();
  const [note, setNote] = useState('');
  function point(e: React.PointerEvent<HTMLButtonElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(box.width, e.clientX - box.left)),
      y: Math.max(0, Math.min(box.height, e.clientY - box.top)),
    };
  }
  function pick(button: HTMLButtonElement, selection?: ReturnType<typeof rect>) {
    const img = button.parentElement?.querySelector('img');
    if (!img) return;
    try {
      setSelected(crop(img, selection ?? { left: 0, top: 0, width: img.clientWidth, height: img.clientHeight }));
    } catch {
      mfToast.error('Couldn’t copy this region', { description: 'Try a smaller selection.' });
    }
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
          if (e.key === 'Enter') pick(e.currentTarget);
        }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          start.current = point(e);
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
          const box = rect(start.current, point(e));
          start.current = null;
          if (box.width && box.height) pick(e.currentTarget, box);
        }}
      >
        {area && <span className="absolute border border-primary bg-primary/10" style={area} />}
      </button>
      {selected && (
        <div className="fixed bottom-12 right-6 z-50 flex w-64 flex-col gap-2 rounded-md border border-border bg-card p-2 shadow-md">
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
            <Button size="xs" variant="ghost" data-testid="image-cancel" onClick={close}>
              Cancel
            </Button>
            <Button
              size="xs"
              data-testid="image-add"
              onClick={() => {
                if (add([{ kind: 'capture', type: 'screenshot', ...selected, note }])) close();
              }}
            >
              Add to message
            </Button>
          </div>
        </div>
      )}
    </>
  );
}
