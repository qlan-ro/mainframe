import { useRef } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useUiPrefs } from '@/store/ui-prefs';
import { TranscriptWidthHandle } from '../TranscriptWidthHandle';

/** A 680px column centred at x=500 in a 1200px viewport. */
function Harness() {
  const rootRef = useRef<HTMLDivElement>(null);
  return (
    <div ref={rootRef} data-testid="root">
      <div data-testid="viewport">
        <div data-testid="column">
          <TranscriptWidthHandle side="left" rootRef={rootRef} />
          <TranscriptWidthHandle side="right" rootRef={rootRef} />
        </div>
      </div>
    </div>
  );
}
function show(transcriptWidth: number) {
  useUiPrefs.setState({ transcriptWidth });
  render(<Harness />);
  vi.spyOn(screen.getByTestId('column'), 'getBoundingClientRect').mockReturnValue(new DOMRect(160, 0, 680, 0));
  Object.defineProperty(screen.getByTestId('viewport'), 'clientWidth', { value: 1200 });
}
const grip = (side: string) => screen.getByTestId(`transcript-width-handle-${side}`);
const stored = () => useUiPrefs.getState().transcriptWidth;

it.each([
  ['outward from the right grip', 'right', 840, 950, 900],
  ['outward from the left grip', 'left', 160, 100, 800],
  ['past the viewport, which stops it', 'right', 840, 1400, 1200],
  ['in to the 480px floor', 'right', 840, 520, 480],
])('paints a drag %s live and stores it on release', (_, side, from, to, width) => {
  show(680);
  fireEvent.pointerDown(grip(side), { button: 0, clientX: from });
  fireEvent.pointerMove(window, { clientX: to });
  expect(screen.getByTestId('root').style.getPropertyValue('--mf-transcript-width')).toBe(`${width}px`);
  expect(stored()).toBe(680);
  fireEvent.pointerUp(window);
  expect(stored()).toBe(width);
});

it('keeps a wider stored width on a click, and restores the 780px default on a double click', () => {
  show(1400);
  fireEvent.pointerDown(grip('right'), { button: 0, clientX: 840 });
  fireEvent.pointerUp(window);
  expect(stored()).toBe(1400);
  fireEvent.doubleClick(grip('left'));
  expect(stored()).toBe(780);
});

it('names the gestures for screen readers without a hover tooltip', () => {
  show(680);
  const grips = screen.getAllByRole('separator', { name: 'Resize transcript' });
  expect(grips).toHaveLength(2);
  for (const each of grips) {
    expect(each).not.toHaveAttribute('title');
    expect(each).toHaveAttribute('aria-description', 'Drag to resize · double-click to reset');
  }
});
