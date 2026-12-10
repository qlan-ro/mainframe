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
  onOpenSideChat: vi.fn(),
};

function openMenu(props: { temporary?: boolean; canOpenSideChat?: boolean; fork?: ForkAvailability } = {}) {
  render(
    <TooltipProvider>
      <SessionContextMenu
        {...on}
        pinned={false}
        temporary={props.temporary ?? false}
        canOpenSideChat={props.canOpenSideChat ?? true}
        forkAvailability={props.fork ?? { enabled: true }}
      >
        <div>row</div>
      </SessionContextMenu>
    </TooltipProvider>,
  );
  fireEvent.contextMenu(screen.getByText('row'));
}

it.each([
  [
    'a regular row',
    false,
    ['Pin', 'Rename', 'Tags', 'Open in Workspace', 'Fork', 'Open Side Chat', 'Archive'],
    ['Pin', 'Tags', 'Archive'],
  ],
  ['a temporary row', true, ['Rename', 'Open in Workspace', 'Fork', 'Discard'], ['Discard']],
])('%s offers its own actions, in order', (_row, temporary, menu, hover) => {
  openMenu({ temporary, canOpenSideChat: !temporary });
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

it('runs Fork and Open Side Chat, and no Fork while it is unavailable', () => {
  openMenu();
  fireEvent.click(screen.getByTestId('sessions-ctx-side-chat'));
  expect(on.onOpenSideChat).toHaveBeenCalledOnce();

  fireEvent.contextMenu(screen.getByText('row'));
  expect(screen.getByTestId('sessions-ctx-fork')).not.toHaveAttribute('data-disabled');
  fireEvent.click(screen.getByTestId('sessions-ctx-fork'));
  expect(on.onFork).toHaveBeenCalledOnce();
});

it('disables Fork with a reason', () => {
  on.onFork.mockClear();
  openMenu({ fork: { enabled: false, reason: 'Nothing to fork yet' } });
  expect(screen.getByTestId('sessions-ctx-fork')).toHaveAttribute('data-disabled');
  fireEvent.click(screen.getByTestId('sessions-ctx-fork'));
  expect(on.onFork).not.toHaveBeenCalled();
});
