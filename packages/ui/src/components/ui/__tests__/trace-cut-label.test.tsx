import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TraceCollapsible, TraceCollapsibleTrigger, TraceTitle } from '../trace';
import { TooltipProvider } from '../tooltip';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function row(cut: boolean) {
  render(
    <TooltipProvider>
      <TraceCollapsible>
        <TraceCollapsibleTrigger data-testid="row" name="Ran pnpm test">
          <TraceTitle>Ran pnpm test</TraceTitle>
        </TraceCollapsibleTrigger>
      </TraceCollapsible>
    </TooltipProvider>,
  );
  const title = screen.getByText('Ran pnpm test');
  Object.defineProperties(title, { scrollWidth: { value: cut ? 200 : 100 }, clientWidth: { value: 100 } });
  fireEvent.pointerEnter(screen.getByTestId('row'));
  act(() => void vi.advanceTimersByTime(600));
}

it('says a cut-off step in full while the pointer rests on it', () => {
  row(true);
  expect(screen.getByRole('tooltip')).toHaveTextContent('Ran pnpm test');
  fireEvent.pointerLeave(screen.getByTestId('row'));
  expect(screen.queryByRole('tooltip')).toBeNull();
});

it('says nothing over a step that fits', () => {
  row(false);
  expect(screen.queryByRole('tooltip')).toBeNull();
});
