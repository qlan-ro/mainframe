/** What a row offers: its right-click menu and its hover actions. A temporary row can be neither pinned nor tagged. */
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { SessionContextMenu } from '../SessionContextMenu';
import { RowHoverActions } from '../SessionRowHoverActions';
import type { ForkAvailability } from '../view-model/fork-availability';

const on = {
  onPin: vi.fn(),
  onUnpin: vi.fn(),
  onRename: vi.fn(),
  onTags: vi.fn(),
  onArchive: vi.fn(),
  onOpenBeside: vi.fn(),
  onFork: vi.fn(),
};

function openMenu(props: { temporary?: boolean; fork?: ForkAvailability } = {}) {
  render(
    <TooltipProvider>
      <SessionContextMenu
        {...on}
        pinned={false}
        temporary={props.temporary ?? false}
        forkAvailability={props.fork ?? { enabled: true }}
      >
        <div>row</div>
      </SessionContextMenu>
    </TooltipProvider>,
  );
  fireEvent.contextMenu(screen.getByText('row'));
}

it.each([
  ['a regular row', false, ['Pin', 'Rename', 'Tags', 'Open in Workspace', 'Fork', 'Archive'], ['Pin', 'Archive']],
  ['a temporary row', true, ['Rename', 'Open in Workspace', 'Fork', 'Discard'], ['Discard']],
])('%s offers its own actions, in order', (_row, temporary, menu, hover) => {
  openMenu({ temporary });
  expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(menu);

  render(
    <TooltipProvider>
      <RowHoverActions {...on} pinned={false} temporary={temporary} />
    </TooltipProvider>,
  );
  expect(screen.getAllByTestId(/^sessions-row-action-/).map((action) => action.getAttribute('aria-label'))).toEqual(
    hover,
  );
});

it('runs Fork', () => {
  openMenu();
  expect(screen.getByTestId('sessions-ctx-fork')).not.toHaveAttribute('aria-disabled');
  fireEvent.click(screen.getByTestId('sessions-ctx-fork'));
  expect(on.onFork).toHaveBeenCalledOnce();
});

it('disables Fork with a reason', () => {
  on.onFork.mockClear();
  openMenu({ fork: { enabled: false, reason: 'Nothing to fork yet' } });
  expect(screen.getByText('Nothing to fork yet')).toBeVisible();
  expect(screen.getByTestId('sessions-ctx-fork')).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(screen.getByTestId('sessions-ctx-fork'));
  expect(on.onFork).not.toHaveBeenCalled();
});

it.each(['archive', 'pin'])('ignores the second click of a double click on %s, and keeps it from the row', (name) => {
  on.onArchive.mockClear();
  on.onPin.mockClear();
  const openRow = vi.fn();
  render(
    <TooltipProvider>
      <div onClick={openRow}>
        <RowHoverActions {...on} pinned={false} temporary={false} />
      </div>
    </TooltipProvider>,
  );
  const action = screen.getByTestId(`sessions-row-action-${name}`);
  fireEvent.click(action, { detail: 2 });
  expect(on.onArchive).not.toHaveBeenCalled();
  expect(on.onPin).not.toHaveBeenCalled();
  fireEvent.click(action, { detail: 1 });
  expect(name === 'pin' ? on.onPin : on.onArchive).toHaveBeenCalledOnce();
  expect(openRow).not.toHaveBeenCalled();
});
