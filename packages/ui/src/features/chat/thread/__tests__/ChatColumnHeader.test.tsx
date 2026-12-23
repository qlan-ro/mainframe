/** The chat header: what it calls the open conversation, and which controls come with it. */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import type { BotDirectory } from '@qlan-ro/mainframe-types';

const active = vi.hoisted(() => ({ identity: {} as object, titles: {} as Record<string, string> }));
vi.mock('@/features/sessions/use-active-identity', () => ({ useActiveIdentity: () => active.identity }));
vi.mock('@/features/sessions/use-projects', () => ({
  useProjects: () => ({ projects: [{ id: 'p', name: 'Northwind' }] }),
}));
vi.mock('@/features/chat/orchestration/use-session-items', () => ({
  useChatTitle: (id: string) => active.titles[id],
}));
vi.mock('@/features/session-actions/SessionActions', () => ({
  SessionActions: () => <button data-testid="session-actions" />,
}));

import { SidebarProvider } from '@/components/ui/sidebar';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useDirectory } from '@/features/projects/bot-listings';
import { useProjectSettings } from '@/features/projects/project-settings-store';
import { useOverlaysStore } from '@/store/overlays';
import { ChatColumnHeader } from '../ChatColumnHeader';

const bots = (...list: object[]) => ({ loading: false, data: { bots: list } as unknown as BotDirectory });

beforeEach(() => {
  active.titles = { fix: 'Fix the parser' };
  useOverlaysStore.setState({ paletteOpen: false });
  useProjectSettings.setState({ projectId: undefined });
  useDirectory.setState({
    entries: new Map([
      ['p', bots({ id: 'c', name: 'Ada', coordinator: true, chatId: 'lead' }, { id: 'q', name: 'QA', chatId: 'qa' })],
      ['home', bots({ id: 'h', name: 'Assistant', coordinator: true, chatId: 'mine' })],
    ]),
  });
});

const show = (identity: object) => {
  active.identity = { noProject: false, ...identity };
  const onOpenChange = vi.fn();
  render(
    <TooltipProvider>
      <SidebarProvider open onOpenChange={onOpenChange}>
        <ChatColumnHeader />
      </SidebarProvider>
    </TooltipProvider>,
  );
  return onOpenChange;
};
const DETAILS = /session details$/;
const SETTINGS = 'Project settings';

it.each<[string, object, string, (RegExp | string)[]]>([
  ['a session', { chatId: 'fix', projectId: 'p' }, 'Northwind / Fix the parser', [DETAILS]],
  ['a session with no title yet', { chatId: 'new', projectId: 'p' }, 'Northwind / Untitled session', [DETAILS]],
  ['a session outside projects', { chatId: 'fix', noProject: true }, 'Fix the parser', [DETAILS]],
  ['a draft', { projectId: 'p' }, 'Northwind / New session', [DETAILS]],
  ['a bot', { chatId: 'qa', projectId: 'p' }, 'Northwind / QA', [DETAILS]],
  ['a project’s page', { chatId: 'lead', projectId: 'p' }, 'Northwind', [SETTINGS]],
  ['Home', { chatId: 'mine', noProject: true }, 'Home', []],
])('names %s, and offers only what applies to it', (_, identity, name, controls) => {
  show(identity);
  expect(screen.getByRole('button', { name: `Switch conversation, now in ${name}` })).toBeVisible();
  const offered = [DETAILS, SETTINGS].filter((label) => screen.queryByRole('button', { name: label }));
  expect(offered).toEqual(controls);
  expect(screen.getByRole('banner')).toContainElement(screen.getByTestId('session-actions'));
});

it('opens search from the name, project settings from the gear, and hides the sidebar', async () => {
  const user = userEvent.setup();
  const onOpenChange = show({ chatId: 'lead', projectId: 'p' });
  await user.click(screen.getByRole('button', { name: SETTINGS }));
  expect(useProjectSettings.getState().projectId).toBe('p');
  await user.click(screen.getByRole('button', { name: 'Hide sidebar' }));
  expect(onOpenChange).toHaveBeenCalledWith(false);
  await user.click(screen.getByRole('button', { name: /^Switch conversation/ }));
  expect(useOverlaysStore.getState().paletteOpen).toBe(true);
});
