import { useLayoutEffect, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { useTutorialStore } from '@/store/tutorial';
import { useTip } from './use-first-run-tour';
import type { TourStep } from './steps';
import { WsTourLabel } from './WsTourLabel';

type TargetRect = Pick<DOMRect, 'top' | 'left' | 'width' | 'height'>;
export function clampLabelLeft(left: number, viewportWidth: number) {
  return Math.max(8, Math.min(left, viewportWidth - 288 - 8));
}
export function computeLabelStyle(rect: TargetRect, side: TourStep['side']): CSSProperties {
  const left = clampLabelLeft(rect.left, window.innerWidth);
  return side === 'above'
    ? { left, bottom: window.innerHeight - rect.top + 8 }
    : { left, top: rect.top + rect.height + 8 };
}

function Tip() {
  const { tip, dismiss } = useTip();
  const [rect, setRect] = useState<TargetRect>();
  const button = tip && document.querySelector<HTMLElement>(`[data-tut="${tip.target}"]`);
  useLayoutEffect(() => {
    if (!button) return;
    const measure = () => {
      const bounds = button.getBoundingClientRect();
      if (!bounds.width) dismiss();
      else setRect(bounds);
    };
    const close = (e: PointerEvent) => {
      if (!(e.target instanceof Element && e.target.closest('[data-testid="tour-label-card"]'))) dismiss();
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') dismiss();
    };
    measure();
    window.addEventListener('resize', measure);
    document.addEventListener('pointerdown', close, true);
    document.addEventListener('keydown', escape);
    button.addEventListener('click', dismiss);
    return () => {
      window.removeEventListener('resize', measure);
      document.removeEventListener('pointerdown', close, true);
      document.removeEventListener('keydown', escape);
      button.removeEventListener('click', dismiss);
    };
  }, [button, dismiss]);
  if (!tip || !button || !rect) return null;
  return createPortal(
    <>
      <div
        aria-hidden
        className="pointer-events-none fixed z-50 rounded-md ring-1 ring-primary"
        style={{ top: rect.top, left: rect.left, width: rect.width, height: rect.height }}
      />
      <WsTourLabel step={tip} style={computeLabelStyle(rect, tip.side)} onOpen={() => button.click()} />
    </>,
    document.body,
  );
}

export function TutorialOverlay() {
  const completed = useTutorialStore((s) => s.completed);
  return completed ? null : <Tip />;
}
