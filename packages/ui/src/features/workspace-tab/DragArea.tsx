import { useRef, useState } from 'react';
import { pickTarget, type PickTarget } from '@/features/chat/composer/draft-content/PickedNote';
import { useActiveThreadId } from '@/features/chat/runtime/use-active-thread-id';

export interface Area {
  left: number;
  top: number;
  width: number;
  height: number;
}
type Point = { x: number; y: number };

/** A press that slips by less than this is no drag. */
const SLIP = 4;

const between = (a: Point, b: Point): Area => ({
  left: Math.min(a.x, b.x),
  top: Math.min(a.y, b.y),
  width: Math.abs(a.x - b.x),
  height: Math.abs(a.y - b.y),
});

function pointIn({ currentTarget, clientX, clientY }: React.PointerEvent<HTMLElement>): Point {
  const box = currentTarget.getBoundingClientRect();
  return {
    x: Math.max(0, Math.min(box.width, clientX - box.left)),
    y: Math.max(0, Math.min(box.height, clientY - box.top)),
  };
}

export type Take = (target: PickTarget, cover: HTMLElement, part?: Area) => void;

interface DragAreaProps {
  testId: string;
  label: string;
  /** A part, or everything with Enter. */
  take: Take;
  /** A press without a drag takes everything too. */
  pressTakes?: boolean;
  /** The keyboard is elsewhere, in the note. */
  resting: boolean;
}

/** Lies over what a picture is taken of. */
export function DragArea({ testId, label, take, pressTakes, resting }: DragAreaProps) {
  const thread = useActiveThreadId();
  const start = useRef<{ from: Point; target: PickTarget } | null>(null);
  const [area, setArea] = useState<Area>();
  return (
    <button
      type="button"
      ref={(element) => {
        if (!resting) element?.focus();
      }}
      data-testid={testId}
      aria-label={label}
      className="absolute inset-0 z-20 cursor-crosshair touch-none focus-visible:focus-line-inset"
      onKeyDown={(event) => {
        if (event.key !== 'Enter') return;
        // Its key press would land in the note.
        event.preventDefault();
        take(pickTarget(thread), event.currentTarget);
      }}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        start.current = { from: pointIn(event), target: pickTarget(thread) };
      }}
      onPointerMove={(event) => {
        if (start.current) setArea(between(start.current.from, pointIn(event)));
      }}
      onPointerCancel={() => {
        start.current = null;
        setArea(undefined);
      }}
      onPointerUp={(event) => {
        if (!start.current) return;
        const { from, target } = start.current;
        const part = between(from, pointIn(event));
        start.current = null;
        setArea(undefined);
        if (part.width > SLIP && part.height > SLIP) take(target, event.currentTarget, part);
        else if (pressTakes) take(target, event.currentTarget);
      }}
    >
      {area && <span className="absolute border border-primary bg-primary/10" style={area} />}
    </button>
  );
}
