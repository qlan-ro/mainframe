/**
 * AutomationSidebarRow — unit tests.
 *
 * D23: one 36px row — trigger glyph, name, a status dot (running `primary`
 * pulsing / needs-you `warning` / disabled muted / idle plain), and the
 * compact last-run time. Click opens the automation's details.
 */
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { AutomationRowVm } from '../automation-row-view';
import { AutomationSidebarRow } from '../AutomationSidebarRow';

function row(over: Partial<AutomationRowVm> = {}): AutomationRowVm {
  return { id: 'auto-1', name: 'Deploy on merge', trigger: 'schedule', status: 'idle', lastRunAt: null, ...over };
}

function renderRow(r: AutomationRowVm, now = Date.now(), onOpen = vi.fn()) {
  render(
    <TooltipProvider>
      <AutomationSidebarRow row={r} now={now} onOpen={onOpen} />
    </TooltipProvider>,
  );
  return onOpen;
}

describe('AutomationSidebarRow — content', () => {
  it('shows the automation name', () => {
    renderRow(row({ name: 'Nightly backup' }));
    expect(screen.getByTestId('automations-sidebar-row-auto-1')).toHaveTextContent('Nightly backup');
  });

  it('shows "—" when it never ran', () => {
    renderRow(row({ lastRunAt: null }));
    expect(screen.getByTestId('automations-sidebar-row-auto-1')).toHaveTextContent('—');
  });

  it('shows the compact last-run time when it has run', () => {
    const now = 10 * 60_000;
    renderRow(row({ lastRunAt: 5 * 60_000 }), now);
    expect(screen.getByTestId('automations-sidebar-row-auto-1')).toHaveTextContent('5m');
  });
});

describe('AutomationSidebarRow — click', () => {
  it('calls onOpen', () => {
    const onOpen = renderRow(row());
    fireEvent.click(screen.getByTestId('automations-sidebar-row-auto-1'));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});
