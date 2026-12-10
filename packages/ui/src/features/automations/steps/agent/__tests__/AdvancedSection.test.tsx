/**
 * AdvancedSection — the Agent card's rarely-touched fields (todo #234 T15).
 * The toggle sits in the toolbar row and the panel below it, so the two ship
 * as separate exports and the card owns the open state.
 */
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AskAgentStep } from '../../../contract';
import { AdvancedSection } from '../AdvancedSection';

const STEP: AskAgentStep = { id: 'a', kind: 'ask_agent', prompt: [] };

describe('AdvancedSection', () => {
  it('adds an attachment', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<AdvancedSection step={STEP} onChange={onChange} testId="agent-a" />);
    await user.click(screen.getByTestId('agent-a-attachments-add'));
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ attachments: ['screenshot-1.png'] });
  });

  it('patches the timeout from the numeric input, and clears it when emptied', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { rerender } = render(<AdvancedSection step={STEP} onChange={onChange} testId="agent-a" />);
    await user.type(screen.getByTestId('agent-a-timeout'), '4');
    expect(onChange).toHaveBeenLastCalledWith({ timeoutMinutes: 4 });

    rerender(<AdvancedSection step={{ ...STEP, timeoutMinutes: 4 }} onChange={onChange} testId="agent-a" />);
    await user.clear(screen.getByTestId('agent-a-timeout'));
    expect(onChange).toHaveBeenLastCalledWith({ timeoutMinutes: undefined });
  });

  it('renders the expected-results builder bound to step.expects', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<AdvancedSection step={STEP} onChange={onChange} testId="agent-a" />);
    await user.click(screen.getByTestId('agent-a-expects-add'));
    const patch = onChange.mock.calls[0]?.[0] as Partial<AskAgentStep> | undefined;
    expect(patch?.expects).toHaveLength(1);
  });
});
