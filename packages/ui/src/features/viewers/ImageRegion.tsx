import { useRef, useState } from 'react';
import { useActiveThreadId } from '@/features/chat/runtime/use-active-thread-id';
import {
  PickedNote,
  pickTarget,
  regionPlace,
  type Picked,
  type PickTarget,
} from '@/features/chat/composer/draft-content/PickedNote';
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

function useSelection() {
  const thread = useActiveThreadId();
  const [area, setArea] = useState<ReturnType<typeof rect>>();
  const [selected, setSelected] = useState<Picked>();

  function point(e: React.PointerEvent<HTMLButtonElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(box.width, e.clientX - box.left)),
      y: Math.max(0, Math.min(box.height, e.clientY - box.top)),
    };
  }
  function pick(button: HTMLButtonElement, target: PickTarget, selection?: ReturnType<typeof rect>) {
    const img = button.parentElement?.querySelector('img');
    if (!img) return;
    try {
      const [w, h] = [img.clientWidth, img.clientHeight];
      const { left, top, width, height } = selection ?? { left: 0, top: 0, width: w, height: h };
      const part = crop(img, { left, top, width, height });
      setSelected({
        target,
        item: { kind: 'capture', type: 'screenshot', ...part, note: '' },
        place: selection ? regionPlace(part.region) : 'Whole picture',
        at: { x: left / w, y: top / h, w: width / w, h: height / h },
      });
    } catch {
      mfToast.error('Couldn’t copy this region', { description: 'Try a smaller selection.' });
    }
  }
  return { thread, area, setArea, selected, point, pick };
}

export function ImageRegion({ close }: { close: () => void }) {
  const { thread, area, setArea, selected, point, pick } = useSelection();
  const start = useRef<(Point & PickTarget) | null>(null);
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
          if (e.key !== 'Enter') return;
          // Its key press would land in the note.
          e.preventDefault();
          pick(e.currentTarget, pickTarget(thread));
        }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          start.current = { ...point(e), ...pickTarget(thread) };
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
          setArea(undefined);
          if (box.width && box.height) pick(e.currentTarget, target, box);
        }}
      >
        {area && <span className="absolute border border-primary bg-primary/10" style={area} />}
      </button>
      {selected && <PickedNote picked={selected} close={close} />}
    </>
  );
}
