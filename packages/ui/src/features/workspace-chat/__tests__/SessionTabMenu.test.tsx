import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ContextMenuItem } from '@/components/ui/context-menu';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { SessionItem } from '@/features/sessions/view-model/chat-to-thread-custom';
import type { RunTab } from '@/store/run-pane';

const called = vi.hoisted(() => ({ rename: vi.fn() }));
// A session started in this run keeps its local id in the list.
const item = {
  id: '__LOCALID_1',
  remoteId: 'kid',
  title: 'Race review',
  status: 'regular',
  custom: { adapterId: 'claude', projectId: 'p1', tags: [] },
} as unknown as SessionItem;
vi.mock('@assistant-ui/react', () => ({
  useAui: () => ({
    threads: {
      item: ({ id }: { id: string }) => ({ rename: called.rename.bind(null, id) }),
      getState: () => ({ mainThreadId: 'main', threadItems: [item] }),
    },
  }),
  useAuiState: (select: (s: unknown) => unknown) => select({ threads: { threadItems: [item] }, threadListItem: item }),
}));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({
  useDaemonPort: () => 4321,
  useKnownDaemonPort: () => 4321,
}));
vi.mock('@/features/session-actions/SessionActions', () => ({ SessionActions: () => null }));

import { useArchiving } from '@/features/sessions/sidebar/undo-archive';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { WorkspaceTabPill } from '@/layout/WorkspaceTabPill';
import { ConversationMenuSlot } from '../ConversationMenu';
import { SessionTabMenu } from '../SessionTabMenu';

const tab: RunTab = { id: 'chat-kid', kind: 'chat', title: 'Saved title', chatId: 'kid', role: 'session' };
const openMenu = () => fireEvent.click(screen.getByTestId('workspace-actions-chat-kid'));

it('has the menu of the main chat, and acts on the chat of its own tab', async () => {
  const pane = { id: 'pane', active: tab.id, tabs: [tab] };
  render(
    <TooltipProvider>
      <WorkspaceTabPill pane={pane} tab={tab} configs={[]} scopeStatuses={{}} onStop={vi.fn()} />
      <ConversationMenuSlot tabId={tab.id} />
      <SessionTabMenu
        tabId={tab.id}
        item={item}
        first={<ContextMenuItem>First</ContextMenuItem>}
        last={<ContextMenuItem>Last</ContextMenuItem>}
      />
    </TooltipProvider>,
  );
  openMenu();
  const rows = String(screen.getAllByRole('menuitem').map((row) => row.textContent));
  expect(rows).toMatch(/^Pin,Rename,Tags,Fork.*,First,Search.*,Last,Archive$/);
  await act(async () => fireEvent.click(screen.getByText('Archive')));
  expect([...useArchiving.getState()]).toEqual([JSON.stringify([getActiveDaemon().id, 'kid'])]);

  openMenu();
  fireEvent.click(screen.getByText('Rename'));
  const field = await within(screen.getByRole('tab')).findByRole('textbox');
  await waitFor(() => expect(field).toHaveFocus());
  fireEvent.change(field, { target: { value: 'Lock the queue' } });
  fireEvent.keyDown(field, { key: 'Enter' });
  expect(called.rename).toHaveBeenCalledExactlyOnceWith('__LOCALID_1', 'Lock the queue');
  expect(screen.getByRole('tab')).toHaveTextContent('Race review');
});
