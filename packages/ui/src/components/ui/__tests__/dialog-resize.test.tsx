import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { Dialog, DialogContent, DialogTitle } from '../dialog';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('resizes from a decorative grip: up to the viewport, and never below the dialog’s own size', () => {
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(400);
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(300);
  vi.stubGlobal('innerWidth', 1000);
  vi.stubGlobal('innerHeight', 700);
  render(
    <Dialog open>
      <DialogContent resizeKey="fixture">
        <DialogTitle>Fixture</DialogTitle>
      </DialogContent>
    </Dialog>,
  );
  const grip = screen.getByTestId('dialog-resize-grabber-fixture');
  expect(grip).toHaveAttribute('aria-hidden', 'true');
  expect(grip).toHaveAttribute('tabindex', '-1');

  const dragTo = (clientX: number, clientY: number) => fireEvent.pointerMove(window, { clientX, clientY });
  fireEvent.pointerDown(grip, { button: 0, clientX: 0, clientY: 0 });
  dragTo(5000, 5000);
  expect(screen.getByRole('dialog')).toHaveStyle({ width: '968px', height: '668px' });
  dragTo(-5000, -5000);
  expect(screen.getByRole('dialog')).toHaveStyle({ width: '400px', height: '300px' });
  vi.stubGlobal('innerWidth', 200);
  dragTo(5000, 5000);
  expect(screen.getByRole('dialog')).toHaveStyle({ width: '400px', height: '668px' });
});
