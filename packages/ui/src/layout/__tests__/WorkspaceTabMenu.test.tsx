import { act, fireEvent, render as rtlRender, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useConfirmBridge } from '@/lib/confirm-bridge';
import { useLayoutStore } from '@/store/layout';
import type { RunTab } from '@/store/run-pane';

vi.mock('@/features/sessions/use-active-identity', () => ({
  useActiveIdentity: () => ({ projectId: 'proj-1', chatId: 'chat-1' }),
}));

import { WorkspaceTabPill } from '../WorkspaceTabPill';

const SHELL: RunTab = { id: 'shell', kind: 'terminal', title: 'zsh' };
const WEB: RunTab = { id: 'web', kind: 'preview', title: 'Web', config: 'Web' };
const openTabs = (...tabs: RunTab[]) =>
  useLayoutStore.setState({ run: { dir: 'v', flex: [1, 1], panes: [{ id: 'pane-1', tabs, active: tabs[0]!.id }] } });
const tabIds = () => useLayoutStore.getState().run!.panes[0]!.tabs.map((tab) => tab.id);
const pill = (id: string) => screen.getByTestId(`workspace-tab-${id}`);
const title = (id: string) => screen.getByTestId(`workspace-tab-title-${id}`);

function Tabs() {
  const pane = useLayoutStore((s) => s.run!.panes[0]!);
  return pane.tabs.map((tab) => (
    <WorkspaceTabPill key={tab.id} pane={pane} tab={tab} configs={[]} scopeStatuses={{}} onStop={vi.fn()} />
  ));
}
const render = () => rtlRender(<Tabs />, { wrapper: TooltipProvider });

it('keeps a tab open from its menu, which offers that only while the next one would replace it', () => {
  openTabs({ id: 'peek', kind: 'code', title: 'a.ts', path: 'a.ts', mode: 'preview' }, SHELL);
  render();
  fireEvent.contextMenu(pill('shell'));
  expect(screen.queryByRole('menuitem', { name: 'Keep open' })).toBeNull();
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
  fireEvent.contextMenu(pill('peek'));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Keep open' }));
  expect(title('peek')).not.toHaveClass('italic');
  fireEvent.contextMenu(pill('peek'));
  expect(screen.queryByRole('menuitem', { name: 'Keep open' })).toBeNull();
});

it.each([
  ['its ×', () => fireEvent.click(screen.getByTestId('workspace-tab-close-shell'))],
  [
    'Close in its menu',
    () => {
      fireEvent.contextMenu(pill('shell'));
      fireEvent.click(screen.getByTestId('workspace-close-tab'));
    },
  ],
])('%s asks before it ends a terminal', async (_, close) => {
  openTabs(SHELL, WEB);
  render();
  close();
  expect(useConfirmBridge.getState().pending?.body).toContain('zsh');
  expect(tabIds()).toEqual(['shell', 'web']);
  await act(async () => useConfirmBridge.getState().resolve(true));
  expect(tabIds()).toEqual(['web']);
});
