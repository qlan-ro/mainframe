import { useRef, useState, type RefObject } from 'react';
import { useAddToDraft } from '@/features/chat/composer/draft-content/use-add-to-draft';
import { mfToast } from '@/lib/toast';
import { paintRegion } from './paint-region';

interface Point {
  x: number;
  y: number;
}

const between = (a: Point, b: Point) => ({
  left: Math.min(a.x, b.x),
  top: Math.min(a.y, b.y),
  width: Math.abs(a.x - b.x),
  height: Math.abs(a.y - b.y),
});

/** Over a tab's content: drag to add a picture of a part, Enter for all of it. */
export function CaptureRegion({ content, close }: { content: RefObject<HTMLElement | null>; close: () => void }) {
  const add = useAddToDraft();
  const start = useRef<Point | null>(null);
  const [area, setArea] = useState<ReturnType<typeof between>>();

  async function take(cover: HTMLElement, part?: ReturnType<typeof between>) {
    const node = content.current;
    if (!node) return;
    const box = node.getBoundingClientRect();
    const region = part ?? { left: 0, top: 0, width: box.width, height: box.height };
    try {
      const imageDataUrl = await paintRegion(node, region, cover);
      const size = { w: Math.round(region.width), h: Math.round(region.height) };
      add([{ kind: 'capture', type: 'screenshot', imageDataUrl, region: size, note: '' }]);
    } catch (error) {
      console.warn('[workspace-tab] capture failed', error);
      mfToast.error('Couldn’t take the picture', { description: 'Try a smaller part.' });
    }
    close();
  }

  const at = (event: React.PointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };
  return (
    <button
      type="button"
      ref={(element) => element?.focus()}
      data-testid="capture-region"
      aria-label="Drag over a part, or press Enter for everything on screen"
      className="absolute inset-0 z-20 cursor-crosshair touch-none focus-visible:focus-line-inset"
      onKeyDown={(event) => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        void take(event.currentTarget);
      }}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        start.current = at(event);
      }}
      onPointerMove={(event) => start.current && setArea(between(start.current, at(event)))}
      onPointerCancel={() => {
        start.current = null;
        setArea(undefined);
      }}
      onPointerUp={(event) => {
        const part = start.current && between(start.current, at(event));
        start.current = null;
        setArea(undefined);
        if (part && part.width > 4 && part.height > 4) void take(event.currentTarget, part);
      }}
    >
      {area && <span className="absolute border border-primary bg-primary/10" style={area} />}
    </button>
  );
}
