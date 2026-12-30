/* No DOM equivalent for native gestures: a view's `pan` is read from the element to drive a drag in a test. */
import React from 'react';

type Handler = (event: { x: number; translationY: number; velocityY: number }) => void;
export type Panned = HTMLElement & { pan?: Record<string, Handler | undefined> };

type Built = { handlers: Record<string, unknown> } & Record<string, unknown>;

/** Every setter keeps its value and gives the gesture back. */
const pan = (): Built => {
  const handlers: Record<string, unknown> = {};
  const built: Built = new Proxy({ handlers } as Built, {
    get: (target, name: string) =>
      name === 'handlers' ? target.handlers : (value: unknown) => ((handlers[name] = value), built),
  });
  return built;
};

export const Gesture = { Pan: pan };

export function GestureDetector({ gesture, children }: { gesture: { handlers: object }; children: React.ReactNode }) {
  return (
    <div
      style={{ display: 'contents' }}
      data-gesture
      ref={(node) => {
        if (node) (node as Panned).pan = gesture.handlers as Panned['pan'];
      }}
    >
      {children}
    </div>
  );
}
