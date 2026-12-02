import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Trace, TraceCollapsible, TraceCollapsibleTrigger, TraceLine, TraceTitle } from './trace';

describe('Trace', () => {
  it.each([
    ['running', 'In progress'],
    ['pending', 'To do'],
    ['error', 'Failed'],
    ['warn', 'Needs attention'],
    ['stopped', 'Stopped'],
  ] as const)('gives %s a readable label and a style hook', (status, label) => {
    render(
      <Trace>
        <TraceCollapsible>
          <TraceCollapsibleTrigger>
            <TraceLine status={status}>
              <TraceTitle>Review setup</TraceTitle>
            </TraceLine>
          </TraceCollapsibleTrigger>
        </TraceCollapsible>
      </Trace>,
    );
    const trigger = screen.getByRole('button', { name: `${label}: Review setup` });
    expect(trigger.querySelector('[data-slot=trace-line]')).toHaveAttribute('data-status', status);
    expect(trigger).toHaveClass('focus-visible:focus-line-inset');
  });
});
