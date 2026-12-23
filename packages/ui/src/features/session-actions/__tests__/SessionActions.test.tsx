import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { ShareAction } from '../../branch-view/use-share-action';
import { handOffDialogs } from '../../session-moves/hand-off-request';

const fake = vi.hoisted(() => ({
  custom: {} as Record<string, unknown>,
  parent: null as unknown,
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
vi.mock('../../chat/thread/use-chat-header-parent-link', () => ({ useChatHeaderParentLink: () => fake.parent }));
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

beforeEach(() => {
  fake.custom = { projectId: 'p1', adapterId: 'codex', displayStatus: 'idle' };
  fake.parent = null;
  fake.share = { label: 'Share…', state: { kind: 'ready' }, run: vi.fn() };
  handOffDialogs.addEventListener('open', opened);
});
afterEach(() => {
  handOffDialogs.removeEventListener('open', opened);
  opened.mockClear();
});

it('opens the Hand off dialog for the open chat', () => {
  show();
  fireEvent.click(screen.getByRole('button', { name: 'Hand off…' }));
  const request = { chatId: 'c1', localId: 'p1', title: 'Fix the total', adapterId: 'codex', suggestion: undefined };
  expect((opened.mock.calls[0]![0] as CustomEvent).detail).toEqual({ kind: 'hand-off', request });
});

it('keeps an action that can’t run in place and focusable, and names the reason', () => {
  fake.custom.isRunning = true;
  fake.share = { ...fake.share, state: { kind: 'unavailable', reason: 'Invite someone first' } };
  show();
  const handOff = screen.getByRole('button', { name: 'Hand off. Hand off when the agent is idle' });
  const share = screen.getByRole('button', { name: 'Share. Invite someone first' });
  for (const button of [handOff, share]) {
    expect(button).toHaveAttribute('aria-disabled', 'true');
    button.focus();
    expect(button).toHaveFocus();
    fireEvent.click(button);
  }
  expect(opened).not.toHaveBeenCalled();
  expect(fake.share.run).not.toHaveBeenCalled();
});

it('goes to the parent session, and says when it is gone', () => {
  const onActivate = vi.fn();
  fake.parent = { text: 'Forked from Checkout', relation: 'fork', onActivate };
  const { unmount } = show();
  fireEvent.click(screen.getByRole('button', { name: 'Open parent session. Forked from Checkout' }));
  expect(onActivate).toHaveBeenCalledTimes(1);
  unmount();
  fake.parent = { text: 'Forked from a deleted session', relation: 'fork' };
  show();
  expect(screen.getByRole('button', { name: /deleted session/ })).toHaveAttribute('aria-disabled', 'true');
});
