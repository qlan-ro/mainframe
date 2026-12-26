import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { BotDirectory } from '@qlan-ro/mainframe-types';
import { ContextMenu, ContextMenuTrigger, ContextMenuContent } from '@/components/ui/context-menu';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { ShareAction } from '../../branch-view/use-share-action';
import { useDirectory } from '../../projects/bot-listings';
import { handOffDialogs } from '../../session-moves/hand-off-request';

vi.mock('@/features/cloud/account', async (original) => ({
  ...(await original<typeof import('@/features/cloud/account')>()),
  cloudConfigured: () => true,
}));

const fake = vi.hoisted(() => ({
  custom: {} as Record<string, unknown>,

  share: {} as ShareAction,
}));
vi.mock('@assistant-ui/react', async (original) => ({
  ...(await original<typeof import('@assistant-ui/react')>()),
  useAuiState: (select: (state: unknown) => unknown) => select({ threadListItem: { id: 'c1', remoteId: 'c1' } }),
}));
vi.mock('../../chat/orchestration/use-session-items', () => ({
  useSessionItems: () => [],
  findSession: () => ({ id: 'c1', title: 'Fix the total', status: 'regular', custom: fake.custom }),
}));

vi.mock('../../branch-view/use-share-action', () => ({ useShareAction: () => fake.share }));
vi.mock('../../side-chat/SideChatToggle', () => ({ SideChatToggle: () => null }));
vi.mock('../../session-moves/status', () => ({ useMoveStatus: () => null }));
vi.mock('../../session-moves/use-destinations', () => ({
  useMoveDestinations: () => [{ id: 'studio', label: 'Studio server' }],
}));

const { SessionActions } = await import('../SessionActions');
const opened = vi.fn();
const show = () =>
  render(
    <TooltipProvider>
      <SessionActions />
    </TooltipProvider>,
  );

function menu() {
  render(
    <ContextMenu>
      <ContextMenuTrigger>Open</ContextMenuTrigger>
      <ContextMenuContent>
        <SessionActions menu />
      </ContextMenuContent>
    </ContextMenu>,
  );
  fireEvent.contextMenu(screen.getByText('Open'));
}
beforeEach(() => {
  fake.custom = { projectId: 'p1', adapterId: 'codex', displayStatus: 'idle' };

  fake.share = { hasReaders: true, label: 'Share…', state: { kind: 'ready' }, run: vi.fn() };
  handOffDialogs.addEventListener('open', opened);
});
afterEach(() => {
  handOffDialogs.removeEventListener('open', opened);
  opened.mockClear();
  useDirectory.setState({ entries: new Map() });
});

it('opens the Hand off dialog for the open chat', () => {
  menu();
  fireEvent.click(screen.getByRole('menuitem', { name: 'Hand off…' }));
  const request = { chatId: 'c1', localId: 'p1', title: 'Fix the total', adapterId: 'codex', suggestion: undefined };
  expect((opened.mock.calls[0]![0] as CustomEvent).detail).toEqual({ kind: 'hand-off', request });
});

it('keeps an action that can’t run in place, and names the reason', () => {
  fake.custom.isRunning = true;
  fake.share = { ...fake.share, state: { kind: 'unavailable', reason: 'Invite someone first' } };
  menu();
  for (const reason of ['Hand off when the agent is idle', 'Invite someone first']) {
    const item = screen.getByText(reason).closest('[role=menuitem]')!;
    expect(item).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(item);
  }
  expect(opened).not.toHaveBeenCalled();
  expect(fake.share.run).not.toHaveBeenCalled();
});

it('omits sharing when nobody can read along', () => {
  fake.share.hasReaders = false;
  menu();
  expect(screen.queryByText('Share…')).toBeNull();
});
it('keeps the project coordinator private', () => {
  const data = { bots: [{ id: 'b', chatId: 'c1', coordinator: true }] } as BotDirectory;
  useDirectory.setState({ entries: new Map([['p1', { loading: false, data }]]) });
  menu();
  expect(screen.queryAllByRole('menuitem')).toEqual([]);
});
it('says with whom a chat is shared even when the answer may be old', async () => {
  const note = 'Mainframe Cloud isn’t answering, so this may have changed.';
  fake.share = { ...fake.share, label: 'Shared with Olivia', state: { kind: 'shared', note } };
  show();
  const share = screen.getByRole('button', { name: `Shared with Olivia. ${note}` });
  expect(share).toHaveAttribute('data-lit', 'true');
  act(() => share.focus());
  expect(await screen.findByRole('tooltip')).toHaveTextContent(`Shared with Olivia. ${note}`);
  fireEvent.click(share);
  expect(fake.share.run).toHaveBeenCalledOnce();
});
