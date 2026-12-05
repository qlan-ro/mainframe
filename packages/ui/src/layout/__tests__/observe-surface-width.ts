import { act, screen } from '@testing-library/react';
import { vi } from 'vitest';

export function observeSurfaceWidth() {
  const observers: ResizeObserverCallback[] = [];
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: ResizeObserverCallback) {
        observers.push(callback);
      }
      observe() {}
      disconnect() {}
    },
  );
  return (value: number) =>
    act(() =>
      observers.forEach((resize) =>
        resize(
          [
            {
              target: screen.getByTestId('chat-surface-stub').parentElement?.parentElement,
              contentRect: { width: value },
            } as unknown as ResizeObserverEntry,
          ],
          {} as ResizeObserver,
        ),
      ),
    );
}
