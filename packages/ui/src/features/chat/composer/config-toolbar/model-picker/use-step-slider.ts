'use client';

/**
 * The step slider's own state: the pointer's place while dragging, and the stop arrow keys ask
 * for. Nothing is sent until release, Enter or leaving the track; Escape takes the ask back.
 */
import { useRef, useState, type FocusEvent, type KeyboardEvent, type PointerEvent } from 'react';

/** The knob's own inset in the track. */
const KNOB_INSET = 1.5;

const STEP_KEYS: Record<string, number> = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 };

export interface StepSliderInput {
  count: number;
  /** The applied stop, or -1 while unknown. */
  index: number;
  disabled: boolean;
  /** From the track's ends to the first and last stop. */
  edge: number;
  /** Re-picking the applied stop still sends (an inherited level becomes the chat's own). */
  resendsSame: boolean;
  commit: (index: number) => void;
}

function trackPlace(box: DOMRect | undefined, clientX: number, inset: number) {
  if (!box || box.width <= inset * 2) return 0;
  return Math.min(Math.max((clientX - box.left - inset) / (box.width - inset * 2), 0), 1);
}

export function useStepSlider({ count, index, disabled, edge, resendsSame, commit }: StepSliderInput) {
  const [drag, setDrag] = useState<number | null>(null);
  const [asked, setAsked] = useState<number | null>(null);
  const [pick, setPick] = useState({ applied: index, sent: index });
  if (pick.applied !== index) setPick({ applied: index, sent: index });
  const last = pick.sent;
  const track = useRef<HTMLDivElement>(null);
  const place = (clientX: number) => trackPlace(track.current?.getBoundingClientRect(), clientX, edge + KNOB_INSET);
  const stopAt = (p: number) => Math.round(p * (count - 1));
  const send = (at: number) => {
    setAsked(null);
    if (at === index && at === last && !resendsSame) return;
    setPick({ applied: index, sent: at });
    commit(at);
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (disabled || event.button !== 0 || count < 2) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    track.current?.focus({ preventScroll: true });
    setAsked(null);
    setDrag(place(event.clientX));
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (drag != null) setDrag(place(event.clientX));
  };
  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (drag == null) return;
    setDrag(null);
    send(stopAt(place(event.clientX)));
  };
  const onPointerCancel = () => setDrag(null);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const here = asked ?? last;
    const to = event.key === 'Home' ? 0 : event.key === 'End' ? count - 1 : here + (STEP_KEYS[event.key] ?? NaN);
    if (!Number.isNaN(to)) {
      const next = Math.min(Math.max(to, 0), count - 1);
      setAsked(next === index && next === last && !resendsSame ? null : next);
    } else if (event.key === 'Enter' && asked != null) send(asked);
    else if (event.key === 'Escape' && asked != null) setAsked(null);
    else return;
    event.preventDefault();
    event.stopPropagation();
  };
  const onBlur = (event: FocusEvent<HTMLDivElement>) => {
    if (drag == null && asked != null && event.relatedTarget != null) send(asked);
  };

  const handlers = { onPointerDown, onPointerMove, onPointerUp, onPointerCancel, onKeyDown, onBlur };
  return { track, drag, asked, handlers, send };
}
